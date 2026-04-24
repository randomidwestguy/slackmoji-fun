"use client";

import { useEffect, useRef } from "react";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement | string,
        options: Record<string, unknown>
      ) => string;
      remove: (widgetId: string) => void;
      reset: (widgetId?: string) => void;
    };
  }
}

interface TurnstileProps {
  siteKey: string;
  onToken: (token: string) => void;
  onError?: () => void;
  onExpire?: () => void;
}

/**
 * Cloudflare Turnstile widget (visible, managed mode).
 *
 * Renders the widget inline. When the challenge is solved, `onToken` fires
 * with the verification token. Parent should keep the token in state and
 * send it to the server with the next API call.
 */
export function Turnstile({
  siteKey,
  onToken,
  onError,
  onExpire,
}: TurnstileProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  const onErrorRef = useRef(onError);
  const onExpireRef = useRef(onExpire);

  // Keep latest callbacks fresh without re-rendering the widget.
  useEffect(() => {
    onTokenRef.current = onToken;
    onErrorRef.current = onError;
    onExpireRef.current = onExpire;
  }, [onToken, onError, onExpire]);

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;

    const tryRender = () => {
      if (cancelled || widgetIdRef.current) return;
      if (window.turnstile && containerRef.current) {
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          callback: (token: string) => {
            if (!cancelled) onTokenRef.current(token);
          },
          "error-callback": () => {
            if (!cancelled) onErrorRef.current?.();
          },
          "expired-callback": () => {
            if (!cancelled) onExpireRef.current?.();
          },
          theme: "light",
          appearance: "always",
        });
      } else if (attempts < 100) {
        attempts++;
        setTimeout(tryRender, 100);
      }
    };

    tryRender();

    return () => {
      cancelled = true;
      if (window.turnstile && widgetIdRef.current) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore — widget may already be gone
        }
        widgetIdRef.current = null;
      }
    };
  }, [siteKey]);

  return <div ref={containerRef} className="turnstile-widget" />;
}
