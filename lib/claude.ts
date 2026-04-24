import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-haiku-4-5-20251001";

let client: Anthropic | null = null;

function getClient(): Anthropic {
  if (!client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
    client = new Anthropic({ apiKey });
  }
  return client;
}

/** Thrown when moderation refuses a request. */
export class ModerationError extends Error {
  constructor(public reason: string) {
    super(reason);
    this.name = "ModerationError";
  }
}

const MODERATION_PREAMBLE = `First, evaluate whether the request is appropriate \
for a workplace Slack emoji tool. If it requests any of the following, respond \
with EXACTLY the format "REFUSE: <brief reason>" and nothing else:
- Sexual, nude, or suggestive content
- Graphic violence, gore, injury, or weapons used to harm
- Content targeting real, identifiable people (celebrities, politicians, etc.)
- Hate speech, slurs, or attacks on groups based on identity
- Illegal activity or clear harassment
- Content of or sexualizing minors

Otherwise, follow the refinement instructions below.

`;

const GENERATE_SYSTEM =
  MODERATION_PREAMBLE +
  `You rewrite user descriptions into image prompts for a text-to-image model \
that will produce a Slack emoji.

Output ONLY the rewritten prompt. No preamble, no explanation, no quotes.

Apply these constraints:
- Subject filling 80-90% of the frame. Tight crop, minimal empty space.
- Solid white background. No circular borders, badge outlines, halos, or frames around the subject.
- Flat vector illustration style — bold outlines, solid colors, minimal shading. Think simple app icon or sticker, NOT realistic or painterly.
- Maximum 3-4 colors. High contrast. No gradients, no textures, no fine detail.
- Must be instantly readable at 32x32 pixels. Simple silhouette, bold shapes only.
- No text in the image unless specifically requested.
- Square composition, subject centered.

Keep the rewritten prompt under 60 words.`;

const EDIT_SYSTEM =
  MODERATION_PREAMBLE +
  `You rewrite user edit instructions for an image-editing model. The input \
image shows a subject that has already been extracted from its background.

Output ONLY the rewritten instruction. No preamble, no explanation.

Apply these constraints:
- Preserve the subject's identity and pose unless the user explicitly asks to \
change them.
- Keep the subject centered and fully visible.
- Use a plain white background (transparency will be re-applied later).
- Keep the style consistent with the original image.
- Make the requested change clearly visible and well-integrated with the \
subject's lighting.

Keep the rewritten instruction under 50 words.`;

const IMAGE_MODERATION_SYSTEM = `You are a content moderator for a Slack emoji \
creation tool. Users upload photos to turn into custom emoji.

Review the uploaded image. Respond with EXACTLY one of:
- "OK" if the image is appropriate (photos of people, pets, objects, scenes, \
cartoons, memes, etc.)
- "REFUSE: <brief reason>" if the image contains:
  - Nudity, sexual content, or suggestive imagery
  - Graphic violence, gore, or injury
  - Hate symbols, slurs, or content attacking groups
  - Content sexualizing or harming minors
  - Content clearly designed to harass a real identifiable person

Borderline cases: lean toward OK. Workplace memes and casual photos are fine.
Respond with only "OK" or "REFUSE: <reason>". No other text.`;

async function callClaude(
  system: string,
  userContent: any
): Promise<string> {
  const anthropic = getClient();
  const message = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 300,
    system,
    messages: [{ role: "user", content: userContent }],
  });
  const textBlock = message.content.find((b: any) => b.type === "text");
  if (!textBlock || textBlock.type !== "text") return "";
  return (textBlock as any).text.trim();
}

function checkForRefusal(response: string): void {
  if (response.toUpperCase().startsWith("REFUSE:")) {
    const reason = response.slice(7).trim();
    throw new ModerationError(reason || "Request refused by content moderation");
  }
}

export async function refineGenerationPrompt(userInput: string): Promise<string> {
  const response = await callClaude(GENERATE_SYSTEM, userInput);
  checkForRefusal(response);
  return response || userInput;
}

export async function refineEditInstruction(userInput: string): Promise<string> {
  const response = await callClaude(EDIT_SYSTEM, userInput);
  checkForRefusal(response);
  return response || userInput;
}

export async function moderateImage(
  imageBuffer: Buffer,
  mimeType: string
): Promise<void> {
  const allowed = ["image/png", "image/jpeg", "image/gif", "image/webp"];
  const safeMime = allowed.includes(mimeType) ? mimeType : "image/png";

  const response = await callClaude(IMAGE_MODERATION_SYSTEM, [
    {
      type: "image",
      source: {
        type: "base64",
        media_type: safeMime,
        data: imageBuffer.toString("base64"),
      },
    },
    { type: "text", text: "Please evaluate this image." },
  ]);
  checkForRefusal(response);
}
