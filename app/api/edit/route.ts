import { NextRequest, NextResponse } from "next/server";
import { editImage } from "@/lib/gemini";
import {
  refineEditInstruction,
  moderateImage,
  ModerationError,
} from "@/lib/claude";
import { checkRateLimit, getClientIp } from "@/lib/ratelimit";
import { verifyTurnstile } from "@/lib/turnstile";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);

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

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart body" }, { status: 400 });
  }

  const image = formData.get("image");
  const instruction = (formData.get("instruction") as string | null)?.trim();
  const turnstileToken = formData.get("turnstileToken") as string | null;

  if (!(image instanceof File)) {
    return NextResponse.json({ error: "Image file is required" }, { status: 400 });
  }
  if (!instruction) {
    return NextResponse.json({ error: "Instruction is required" }, { status: 400 });
  }
  if (instruction.length > 500) {
    return NextResponse.json(
      { error: "Instruction too long (max 500 characters)" },
      { status: 400 }
    );
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return NextResponse.json(
      { error: "Image too large (max 10MB)" },
      { status: 400 }
    );
  }
  if (!image.type.startsWith("image/")) {
    return NextResponse.json(
      { error: "Uploaded file is not an image" },
      { status: 400 }
    );
  }

  const captcha = await verifyTurnstile(turnstileToken, ip);
  if (!captcha.success) {
    return NextResponse.json(
      { error: captcha.error || "Captcha verification failed" },
      { status: 403 }
    );
  }

  try {
    const imageBuffer = Buffer.from(await image.arrayBuffer());

    // Claude vision moderates the uploaded image.
    await moderateImage(imageBuffer, image.type);

    // Claude refines + moderates the instruction text.
    const refined = await refineEditInstruction(instruction);

    // Call Nano Banana to edit.
    const result = await editImage(imageBuffer, image.type, refined);

    return new NextResponse(new Uint8Array(result.imageBuffer), {
      status: 200,
      headers: {
        "Content-Type": result.mimeType,
        "X-Refined-Prompt": encodeURIComponent(refined),
      },
    });
  } catch (err: any) {
    if (err instanceof ModerationError) {
      return NextResponse.json(
        {
          error:
            "That image or instruction can't be used for a workplace emoji. Try something else.",
        },
        { status: 400 }
      );
    }
    console.error("[api/edit] error:", err);
    return NextResponse.json(
      { error: err?.message || "Image editing failed" },
      { status: 500 }
    );
  }
}
