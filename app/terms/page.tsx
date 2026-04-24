import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms & content policy — slackmoji.fun",
};

export default function Terms() {
  return (
    <main className="terms-page">
      <h1>Terms &amp; content policy</h1>

      <p>
        slackmoji.fun is a free tool for making Slack emoji. Using the site
        means you agree to the terms below.
      </p>

      <h2>What this site is for</h2>
      <p>
        Turning your own photos, or your own ideas, into small transparent
        images you can upload to Slack as custom emoji. That&apos;s it.
      </p>

      <h2>What isn&apos;t allowed</h2>
      <p>
        Don&apos;t use slackmoji.fun to create, upload, or generate content
        that is:
      </p>
      <ul>
        <li>Sexual, sexually suggestive, or featuring nudity</li>
        <li>Graphic violence, gore, or depictions of serious harm</li>
        <li>Hate speech, slurs, or attacks on protected groups</li>
        <li>
          Images of real people without their consent, or used in harmful,
          defamatory, or harassing contexts
        </li>
        <li>Sexualized imagery involving minors, in any form</li>
        <li>
          Anything illegal, including content promoting violence, weapons of
          mass harm, or self-harm
        </li>
      </ul>
      <p>
        We run automated content moderation on uploads and prompts. It
        isn&apos;t perfect. If something slips through, that doesn&apos;t mean
        it&apos;s allowed — the policy above is what matters.
      </p>

      <h2>What happens to your stuff</h2>
      <p>
        In <strong>Cutout</strong> mode, your photo never leaves your browser.
        Everything happens locally on your device.
      </p>
      <p>
        In <strong>Remix</strong> and <strong>Imagine</strong> modes, your
        prompt (and, for Remix, your uploaded image) is sent to Anthropic (for
        moderation and prompt tuning) and Google (for image generation). Those
        providers have their own privacy and data-use policies. We don&apos;t
        store your images or prompts ourselves.
      </p>

      <h2>Rate limits &amp; fair use</h2>
      <p>
        We rate-limit requests per IP to keep costs sustainable. Attempts to
        bypass rate limits, scrape the site, or run automated generation are
        not allowed and will be blocked.
      </p>

      <h2>Liability</h2>
      <p>
        The site is provided as-is with no warranties. We aren&apos;t
        responsible for how you or anyone else uses what gets generated. If
        you think something violates this policy, email us at the contact
        address in the footer.
      </p>

      <h2>Changes</h2>
      <p>
        These terms may change as the site evolves. The date of last update
        and any material changes will be reflected here.
      </p>

      <p className="updated">Last updated: April 2026</p>

      <a href="/" className="terms-back">
        ← Back to slackmoji.fun
      </a>
    </main>
  );
}
