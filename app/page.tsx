"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Turnstile } from "@/components/Turnstile";
import { usePostHog } from "posthog-js/react";

type Mode = "cutout" | "remix" | "imagine";
type Stage = "idle" | "processing" | "result" | "error";

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

const PROGRESS_LABELS: Record<string, string> = {
  "fetch:model": "Downloading model",
  "fetch:config": "Fetching config",
  "compute:inference": "Removing background",
  "compute:preprocess": "Analyzing image",
  "compute:postprocess": "Finalizing cutout",
};

const IMAGINE_EXAMPLES = [
  "a confused-looking shiba with a briefcase",
  "a tiny wizard casting a fireball, flat sticker style",
  "a yellow rubber duck wearing aviator sunglasses",
  "a slice of pizza with googly eyes, smiling",
  "a sleepy cat in a coffee cup",
  "a raccoon in a top hat holding a tiny cane",
  "a very smug frog wearing a turtleneck",
  "a dinosaur in sunglasses giving a thumbs up",
  "a blobfish looking deeply unimpressed",
  "a capybara relaxing in a hot spring",
];

/** Fisher-Yates shuffle — returns a new shuffled array, does not mutate. */
function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function randomPlaceholder(): string {
  return IMAGINE_EXAMPLES[Math.floor(Math.random() * IMAGINE_EXAMPLES.length)];
}

async function removeBg(
  blob: Blob,
  onProgress?: (label: string, pct: number) => void
): Promise<Blob> {
  const { removeBackground } = await import("@imgly/background-removal");
  return await removeBackground(blob, {
    progress: (key: string, current: number, total: number) => {
      if (!onProgress) return;
      const pct = total ? Math.round((current / total) * 100) : 0;
      onProgress(PROGRESS_LABELS[key] || key.replace(/[:_]/g, " "), pct);
    },
  });
}

/**
 * Trim transparent pixels, then scale the subject to fill 128×128 with a
 * small padding border. Ensures the subject fills the frame tightly
 * regardless of how much whitespace the image model put around it.
 */
async function fitTo128(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);

  const scan = document.createElement("canvas");
  scan.width = bitmap.width;
  scan.height = bitmap.height;
  const scanCtx = scan.getContext("2d")!;
  scanCtx.drawImage(bitmap, 0, 0);
  const { data } = scanCtx.getImageData(0, 0, bitmap.width, bitmap.height);

  let minX = bitmap.width, maxX = 0;
  let minY = bitmap.height, maxY = 0;

  for (let y = 0; y < bitmap.height; y++) {
    for (let x = 0; x < bitmap.width; x++) {
      const alpha = data[(y * bitmap.width + x) * 4 + 3];
      if (alpha > 25) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (minX > maxX || minY > maxY) {
    minX = 0; maxX = bitmap.width - 1;
    minY = 0; maxY = bitmap.height - 1;
  }

  const pad = 2;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(bitmap.width - 1, maxX + pad);
  maxY = Math.min(bitmap.height - 1, maxY + pad);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;

  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const scale = Math.min(128 / cropW, 128 / cropH);
  const w = cropW * scale;
  const h = cropH * scale;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, minX, minY, cropW, cropH, (128 - w) / 2, (128 - h) / 2, w, h);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("toBlob failed"))),
      "image/png"
    );
  });
}

export default function Page() {
  const [mode, setMode] = useState<Mode>("cutout");
  const [stage, setStage] = useState<Stage>("idle");
  const [file, setFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [prompt, setPrompt] = useState("");
  const [resultBlob, setResultBlob] = useState<Blob | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [progressLabel, setProgressLabel] = useState("Warming up…");
  const [progressPct, setProgressPct] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [filename, setFilename] = useState("");
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);

  // Imagine mode — shuffled chips and rotating placeholder
  const [shuffledImagineExamples, setShuffledImagineExamples] = useState(
    () => shuffle(IMAGINE_EXAMPLES)
  );
  const [imaginePlaceholder, setImaginePlaceholder] = useState(
    () => randomPlaceholder()
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const posthog = usePostHog();

  const needsTurnstile = !!TURNSTILE_SITE_KEY && mode !== "cutout";
  const turnstileOk = !needsTurnstile || !!turnstileToken;

  const switchMode = (m: Mode) => {
    if (m === mode) return;
    setMode(m);
    resetAll();
  };

  const resetAll = useCallback(() => {
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setFile(null);
    setFilePreviewUrl(null);
    setPrompt("");
    setResultBlob(null);
    setResultUrl(null);
    setProgressPct(0);
    setProgressLabel("Warming up…");
    setErrorMsg("");
    setFilename("");
    setTurnstileToken(null);
    setStage("idle");
    if (fileInputRef.current) fileInputRef.current.value = "";
    // Re-shuffle and pick a new placeholder every time we reset
    setShuffledImagineExamples(shuffle(IMAGINE_EXAMPLES));
    setImaginePlaceholder(randomPlaceholder());
  }, [filePreviewUrl, resultUrl]);

  const showError = (msg: string) => {
    setErrorMsg(msg);
    setStage("error");
  };

  const onFileSelected = async (selected: File) => {
    if (!selected.type.startsWith("image/")) {
      showError("That doesn't look like an image file.");
      return;
    }
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    setFile(selected);
    setFilePreviewUrl(URL.createObjectURL(selected));
    setErrorMsg("");
    if (mode === "cutout") runCutout(selected);
  };

  async function runCutout(f: File) {
    setStage("processing");
    setProgressLabel("Removing background…");
    setProgressPct(0);
    try {
      const cutout = await removeBg(f, (label, pct) => {
        setProgressLabel(label);
        setProgressPct(pct);
      });
      setProgressLabel("Resizing to 128×128…");
      const final = await fitTo128(cutout);
      finalizeResult(final);
    } catch (err: any) {
      console.error(err);
      showError(err?.message || "Background removal failed.");
    }
  }

  async function runRemix() {
    if (!file || !prompt.trim()) return;
    if (needsTurnstile && !turnstileToken) {
      showError("Please complete the bot check before submitting.");
      return;
    }
    setStage("processing");
    setProgressLabel("Removing background…");
    setProgressPct(0);
    try {
      const cutout = await removeBg(file, (label, pct) => {
        setProgressLabel(label);
        setProgressPct(pct);
      });
      setProgressLabel("Editing with AI…");
      setProgressPct(50);
      const formData = new FormData();
      formData.append("image", cutout, "cutout.png");
      formData.append("instruction", prompt.trim());
      if (turnstileToken) formData.append("turnstileToken", turnstileToken);
      const editRes = await fetch("/api/edit", { method: "POST", body: formData });
      if (!editRes.ok) {
        const { error } = await editRes.json().catch(() => ({ error: "Edit failed" }));
        throw new Error(error);
      }
      const editedBlob = await editRes.blob();
      setProgressLabel("Cleaning background…");
      setProgressPct(75);
      const recleaned = await removeBg(editedBlob);
      setProgressLabel("Resizing to 128×128…");
      setProgressPct(95);
      const final = await fitTo128(recleaned);
      finalizeResult(final);
    } catch (err: any) {
      console.error(err);
      showError(err?.message || "Remix failed.");
    }
  }

  async function runImagine() {
    if (!prompt.trim()) return;
    if (needsTurnstile && !turnstileToken) {
      showError("Please complete the bot check before submitting.");
      return;
    }
    setStage("processing");
    setProgressLabel("Imagining image…");
    setProgressPct(30);
    try {
      const res = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt.trim(), turnstileToken }),
      });
      if (!res.ok) {
        const { error } = await res.json().catch(() => ({ error: "Generate failed" }));
        throw new Error(error);
      }
      const generatedBlob = await res.blob();
      setProgressLabel("Removing background…");
      setProgressPct(70);
      const cutout = await removeBg(generatedBlob);
      setProgressLabel("Resizing to 128×128…");
      setProgressPct(95);
      const final = await fitTo128(cutout);
      finalizeResult(final);
    } catch (err: any) {
      console.error(err);
      showError(err?.message || "Generation failed.");
    }
  }

  function finalizeResult(blob: Blob) {
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    setResultBlob(blob);
    setResultUrl(URL.createObjectURL(blob));
    setProgressPct(100);
    setFilename("");
    posthog?.capture("emoji_generated", { mode });
    setStage("result");
  }

  function download() {
    if (!resultBlob) return;
    const safe =
      filename.trim().replace(/[^a-z0-9\-_]/gi, "-").toLowerCase() || "slackmoji";
      posthog?.capture("emoji_downloaded", { filename: safe, mode });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(resultBlob);
    a.download = `${safe}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      if (stage !== "idle" || mode === "imagine") return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) onFileSelected(f);
          return;
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, mode, filePreviewUrl]);

  useEffect(() => {
    return () => {
      if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
      if (resultUrl) URL.revokeObjectURL(resultUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const Dropzone = (
    <div
      className={`dropzone ${dragOver ? "drag-over" : ""}`}
      role="button"
      tabIndex={0}
      onClick={() => fileInputRef.current?.click()}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          fileInputRef.current?.click();
        }
      }}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragEnter={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={(e) => { if (e.target === e.currentTarget) setDragOver(false); }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f) onFileSelected(f);
      }}
    >
      <input
        type="file"
        accept="image/*"
        hidden
        ref={fileInputRef}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFileSelected(f);
        }}
      />
      <div className="drop-inner">
        <svg
          className="drop-icon"
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M24 32V8" />
          <path d="M14 18L24 8L34 18" />
          <path d="M8 34V38C8 39.1046 8.89543 40 10 40H38C39.1046 40 40 39.1046 40 38V34" />
        </svg>
        <div className="drop-title">Drop an image</div>
        <div className="drop-hint">or click to browse</div>
      </div>
    </div>
  );

  const Thumb = file && filePreviewUrl && (
    <div className="thumb-row">
      <img src={filePreviewUrl} alt="" />
      <div className="info">
        <div className="filename">{file.name}</div>
        <div className="size">{(file.size / 1024).toFixed(1)} KB</div>
      </div>
      <button
        type="button"
        className="change-btn"
        onClick={() => fileInputRef.current?.click()}
      >
        Change
      </button>
      <input
        type="file"
        accept="image/*"
        hidden
        ref={fileInputRef}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFileSelected(f);
        }}
      />
    </div>
  );

  return (
    <main className="container">
      <header>
        <h1>
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              resetAll();
              setMode("cutout");
            }}
          >
            slackmoji<span className="dot">.</span>fun
          </a>
        </h1>
        <p className="lede">Make your own custom slackmojis.</p>
        <p className="lede">
          Images will automatically scale to Slack&apos;s required size.
        </p>
      </header>

      {(stage === "idle" || stage === "error") && (
        <div className="modes" role="tablist">
          {(["cutout", "remix", "imagine"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              className={`mode-btn ${mode === m ? "active" : ""}`}
              onClick={() => switchMode(m)}
            >
              {m === "cutout" ? "Cutout" : m === "remix" ? "Remix" : "Imagine"}
              <small>
                {m === "cutout"
                  ? "remove a background"
                  : m === "remix"
                  ? "add to an image"
                  : "make from scratch"}
              </small>
            </button>
          ))}
        </div>
      )}

      {stage === "idle" && mode === "cutout" && Dropzone}

      {stage === "idle" && mode === "remix" && (
        <>
          {file ? Thumb : Dropzone}
          {file && (
            <div>
              <label className="field-label" htmlFor="remix-prompt">
                Describe the change
              </label>
              <textarea
                id="remix-prompt"
                className="prompt-box"
                placeholder="example: add a small party hat"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                maxLength={500}
              />
              {needsTurnstile && (
                <Turnstile siteKey={TURNSTILE_SITE_KEY!} onToken={setTurnstileToken} />
              )}
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-primary btn-large"
                  onClick={runRemix}
                  disabled={!prompt.trim() || !turnstileOk}
                >
                  Remix it
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {stage === "idle" && mode === "imagine" && (
        <div>
          <label className="field-label" htmlFor="imagine-prompt">
            Describe your emoji
          </label>
          <textarea
            id="imagine-prompt"
            className="prompt-box"
            placeholder={imaginePlaceholder}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            maxLength={500}
            autoFocus
          />
          {needsTurnstile && (
            <Turnstile siteKey={TURNSTILE_SITE_KEY!} onToken={setTurnstileToken} />
          )}
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-primary btn-large"
              onClick={runImagine}
              disabled={!prompt.trim() || !turnstileOk}
            >
              Imagine it
            </button>
          </div>
        </div>
      )}

      {stage === "processing" && (
        <section className="processing">
          <div className="progress-label">{progressLabel}</div>
          <div className="progress-track">
            <div className="progress-bar" style={{ width: `${progressPct}%` }} />
          </div>
          <p className="note">
            {mode === "cutout"
              ? "First run downloads the background-removal model (~40 MB). It's cached after that."
              : mode === "remix"
              ? "Editing images can take 10–20 seconds. We clean the background afterward to keep transparency sharp."
              : "Generation usually takes 5–15 seconds. The background gets cleaned up automatically when it arrives."}
          </p>
        </section>
      )}

      {stage === "result" && resultUrl && resultBlob && (
        <section className="result">
          <div className="preview-wrap">
            <div className="checker">
              <img src={resultUrl} alt="Your slackmoji" width={128} height={128} />
            </div>
            <div className="preview-meta">
              <span><strong>128 × 128</strong></span>
              <span><strong>{(resultBlob.size / 1024).toFixed(1)} KB</strong></span>
            </div>
          </div>

          <div className="controls">
            <div>
              <label className="field-label" htmlFor="filename">
                Filename
              </label>
              <div className="filename-row">
                <input
                  id="filename"
                  type="text"
                  value={filename}
                  onChange={(e) => setFilename(e.target.value)}
                  placeholder="filename (optional)"
                />
                <span className="suffix">.png</span>
              </div>
            </div>
            <div className="btn-row">
              <button type="button" className="btn" onClick={resetAll}>
                Try another
              </button>
              <button type="button" className="btn btn-primary" onClick={download}>
                Download
              </button>
            </div>
          </div>

          <section className="how-to">
            <h2 className="how-to-title">How to add this to Slack</h2>
            <ol className="steps">
              <li>
                In any Slack message field, click the smiley face icon to open
                the emoji picker.
              </li>
              <li>
                Click <strong>Add Emoji</strong> at the bottom of the picker.
              </li>
              <li>
                Upload your PNG, give it a name like <code>:my-emoji:</code>,
                then hit <strong>Save</strong>.
              </li>
            </ol>
            <p className="how-to-note">
              Some workspaces require an admin to add custom emoji. If you hit a
              wall, ask your workspace owner.
            </p>
          </section>
        </section>
      )}

      {stage === "error" && (
        <>
          <section className="error">
            <strong>Something went wrong</strong>
            {errorMsg}
          </section>
          <div className="btn-row">
            <button type="button" className="btn" onClick={resetAll}>
              Start over
            </button>
          </div>
        </>
      )}

      <footer>
        <p>
          I built this to create a little whimsy in the world. Nothing ever leaves your browser in cutout mode. Remix and imagine
          use the Gemini API (Nano Banana) for image work and Claude Haiku for
          prompt tuning and content moderation. Background removal by{" "}
          <a
            href="https://github.com/imgly/background-removal-js"
            target="_blank"
            rel="noopener"
          >
            @imgly
          </a>
          .
        </p>
        <p className="footer-meta">
          &copy; 2026 Midwesternish &nbsp;&middot;&nbsp;{" "}
          <a href="/terms">Terms</a> &nbsp;&middot;&nbsp;{" "}
          <a href="mailto:contact@slackmoji.fun">Contact</a>
          <p className="footer-meta">Made with &#10084;&#65039; in Kansas City</p>
        </p>
      </footer>
    </main>
  );
}
