import { NextRequest, NextResponse } from "next/server";
import { generateImage } from "@/lib/gemini";
import { refineGenerationPrompt, ModerationError } from "@/lib/claude";
import { checkRateLimit, getClientIp } from "@/lib/ratelimit";
import { verifyTurnstile } from "@/lib/turnstile";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);

  // Rate limit
  const limit = await checkRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: `Rate limit exceeded. Try again in ${Math.ceil(
          limit.resetSeconds / 60
        )} minutes.`,
      },
      { status: 429 }
    );
  }

  let body: { prompt?: string; turnstileToken?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const userPrompt = (body.prompt || "").trim();
  if (!userPrompt) {
    return NextResponse.json({ error: "Prompt is required" }, { status: 400 });
  }
  if (userPrompt.length > 500) {
    return NextResponse.json(
      { error: "Prompt too long (max 500 characters)" },
      { status: 400 }
    );
  }

  // Verify Turnstile
  const captcha = await verifyTurnstile(body.turnstileToken, ip);
  if (!captcha.success) {
    return NextResponse.json(
      { error: captcha.error || "Captcha verification failed" },
      { status: 403 }
    );
  }

  try {
    // Claude refines + moderates the prompt. Throws ModerationError if refused.
    const refinedPrompt = await refineGenerationPrompt(userPrompt);

    // Call Nano Banana.
    const { imageBuffer, mimeType } = await generateImage(refinedPrompt);

    return new NextResponse(new Uint8Array(imageBuffer), {
      status: 200,
      headers: {
        "Content-Type": mimeType,
        "X-Refined-Prompt": encodeURIComponent(refinedPrompt),
      },
    });
  } catch (err: any) {
    if (err instanceof ModerationError) {
      return NextResponse.json(
        {
          error:
            "That request can't be used to make a workplace emoji. Try something else.",
        },
        { status: 400 }
      );
    }
    console.error("[api/generate] error:", err);
    return NextResponse.json(
      { error: err?.message || "Image generation failed" },
      { status: 500 }
    );
  }
}
