# slackmoji.fun

A Next.js app that turns photos and descriptions into 128×128 transparent PNGs ready to upload as Slack emoji. Three modes:

- **Cutout** — upload a photo, background removed in browser, resized PNG out. No API calls.
- **Remix** — upload a photo, describe a change, Claude tunes the prompt, Nano Banana edits.
- **Imagine** — skip the photo. Describe what you want, Claude rewrites for emoji output, Nano Banana generates.

## Stack

- Next.js 16 (App Router) on Node 20+
- Gemini API (`gemini-2.5-flash-image`, a.k.a. Nano Banana) for image generation/editing
- Claude Haiku for prompt refinement + content moderation (text + vision)
- Cloudflare Turnstile for bot protection on Remix/Imagine
- @imgly/background-removal runs in the browser via WebAssembly
- Redis (Railway plugin) for per-IP rate limiting
- TypeScript throughout

## Environment variables

See `.env.example`. Required for production:

| Variable | Where | Notes |
|---|---|---|
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey | Paid key required for Nano Banana |
| `ANTHROPIC_API_KEY` | https://console.anthropic.com/settings/keys | |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | https://dash.cloudflare.com/?to=/:account/turnstile | Public, exposed to browser |
| `TURNSTILE_SECRET_KEY` | Same as above | Server-only secret |
| `REDIS_URL` | Auto-injected by Railway Redis plugin | |
| `RATE_LIMIT_PER_HOUR` | Optional, defaults to `20` | Per-IP hourly cap |

If `TURNSTILE_SECRET_KEY` or `NEXT_PUBLIC_TURNSTILE_SITE_KEY` are unset, Turnstile is skipped. If `REDIS_URL` is unset, rate limiting is disabled. These fail-open defaults are for dev convenience — in production you want all three configured.

## Local development

```bash
npm install
cp .env.example .env.local
# fill in keys in .env.local
npm run dev
```

Opens at http://localhost:3000.

## Deploy to Railway

See the deployment walkthrough in the chat where this was built, or:

1. Push repo to GitHub
2. Create Railway project from GitHub
3. Add Redis plugin
4. Set all env vars in the Next.js service's Variables tab
5. Redeploy
6. Add custom domain in Settings → Networking

## Project layout

```
app/
  page.tsx                 # 3-mode UI (client)
  layout.tsx               # root layout + Turnstile script loader
  globals.css              # all styles
  api/
    edit/route.ts          # Remix endpoint
    generate/route.ts      # Imagine endpoint
  terms/page.tsx           # Terms of Use
components/
  Turnstile.tsx            # Cloudflare Turnstile widget wrapper
lib/
  gemini.ts                # Nano Banana wrapper
  claude.ts                # Prompt refinement + image moderation
  ratelimit.ts             # Redis rate limiter (fail-open if no Redis)
  turnstile.ts             # Server-side Turnstile verification
```

## Content moderation

Three layers:

1. **Gemini safety filters** — built into Nano Banana, refuses most NSFW/violent prompts
2. **Claude text moderation** — evaluates every Remix instruction and Imagine prompt before it hits Gemini, returns `REFUSE: <reason>` for inappropriate requests
3. **Claude vision moderation** — evaluates every Remix photo upload, refuses clearly inappropriate images

## Cost control

Before going live:

1. Set a monthly spend cap on your Google Cloud billing account
2. Set a spend limit in the Anthropic Console
3. Confirm `RATE_LIMIT_PER_HOUR` is a value you're comfortable with (default 20)

Typical cost per request: ~$0.04 per Remix or Imagine (Cutout is free).
