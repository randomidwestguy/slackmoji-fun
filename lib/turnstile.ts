/**
 * Cloudflare Turnstile server-side verification.
 * https://developers.cloudflare.com/turnstile/get-started/server-side-validation/
 */

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface TurnstileResult {
  success: boolean;
  error?: string;
}

/**
 * Verify a Turnstile token against Cloudflare's API.
 * If TURNSTILE_SECRET_KEY is not set, returns success=true (dev convenience).
 * In production you MUST set it.
 */
export async function verifyTurnstile(
  token: string | null | undefined,
  remoteIp?: string
): Promise<TurnstileResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    console.warn("[turnstile] TURNSTILE_SECRET_KEY not set — skipping verification.");
    return { success: true };
  }

  if (!token) {
    return { success: false, error: "Missing captcha token" };
  }

  try {
    const body = new URLSearchParams();
    body.append("secret", secret);
    body.append("response", token);
    if (remoteIp) body.append("remoteip", remoteIp);

    const res = await fetch(VERIFY_URL, { method: "POST", body });
    const data = (await res.json()) as {
      success: boolean;
      "error-codes"?: string[];
    };

    if (!data.success) {
      return {
        success: false,
        error:
          "Captcha failed — please try again" +
          (data["error-codes"]?.length
            ? ` (${data["error-codes"].join(", ")})`
            : ""),
      };
    }
    return { success: true };
  } catch (err) {
    console.error("[turnstile] verification error:", err);
    return { success: false, error: "Captcha verification failed" };
  }
}
