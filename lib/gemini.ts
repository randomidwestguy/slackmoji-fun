import { GoogleGenAI } from "@google/genai";

// Nano Banana = gemini-2.5-flash-image (speed/cost optimized).
// Upgrade to "gemini-3.1-flash-image-preview" (Nano Banana 2) or
// "gemini-3-pro-image-preview" (Pro) for higher quality.
const MODEL = "gemini-2.5-flash-image";

let client: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!client) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

export interface GeminiImageResult {
  imageBuffer: Buffer;
  mimeType: string;
}

function extractImage(response: any): GeminiImageResult {
  const parts = response?.candidates?.[0]?.content?.parts || [];
  const texts: string[] = [];
  for (const part of parts) {
    if (part.text) texts.push(part.text);
    if (part.inlineData) {
      return {
        imageBuffer: Buffer.from(part.inlineData.data, "base64"),
        mimeType: part.inlineData.mimeType || "image/png",
      };
    }
  }
  const textMsg = texts.join(" ").trim();
  throw new Error(
    textMsg
      ? `Gemini returned no image. Response: ${textMsg.slice(0, 300)}`
      : "Gemini returned no image (may have been blocked by safety filters)."
  );
}

/** Generate an image from a text prompt. */
export async function generateImage(prompt: string): Promise<GeminiImageResult> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: MODEL,
    contents: prompt,
  });
  return extractImage(response);
}

/** Edit an image using a natural-language instruction. */
export async function editImage(
  imageBuffer: Buffer,
  mimeType: string,
  instruction: string
): Promise<GeminiImageResult> {
  const ai = getClient();
  const response = await ai.models.generateContent({
    model: MODEL,
    contents: [
      { text: instruction },
      {
        inlineData: {
          mimeType,
          data: imageBuffer.toString("base64"),
        },
      },
    ],
  });
  return extractImage(response);
}
