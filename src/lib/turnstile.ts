// Cloudflare's bot check. lulu wants a new token with every message when its settings hold a site key.
// https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/

const SCRIPT =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

// How long Cloudflare may take while the visitor has nothing to do.
const CHECK_TIMEOUT_MS = 30_000;

// The normal check is 300px wide, and the Chat frames it. With less room, only the compact one fits.
const NORMAL_MIN_WIDTH = 306;

interface Turnstile {
  render(container: HTMLElement, options: object): string;
  remove(widget: string): void;
}

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let loading: Promise<Turnstile> | undefined;

// Loads Cloudflare's script once. A failure clears it, so the next message tries again.
export const loadTurnstile = () =>
  (loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      loading = undefined;
      script.remove();
      reject(new Error("Couldn't load the bot check."));
    };
    script.src = SCRIPT;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : fail();
    script.onerror = fail;
    document.head.append(script);
  }));

// Gets one token. The check stays invisible unless Cloudflare needs the visitor: then it shows inside `container`,
// and `onAsk` is called.
export async function getToken(
  siteKey: string,
  container: HTMLElement,
  onAsk: () => void,
): Promise<string> {
  let timer: number | undefined;
  let widget: string | undefined;
  let turnstile: Turnstile | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = (reason: string) =>
        reject(new Error(`The bot check failed: ${reason}`));
      timer = window.setTimeout(() => fail("timed out"), CHECK_TIMEOUT_MS);
      loadTurnstile().then((loaded) => {
        // Too late: the wait is over and the message has failed.
        if (!container.isConnected) return;
        turnstile = loaded;
        widget = loaded.render(container, {
          sitekey: siteKey,
          appearance: "interaction-only",
          size: container.clientWidth < NORMAL_MIN_WIDTH ? "compact" : "normal",
          theme:
            document.documentElement.dataset.theme === "dark"
              ? "dark"
              : "light",
          retry: "never",
          "response-field": false,
          callback: resolve,
          "error-callback": (code: string) => {
            fail(code);
            return true;
          },
          "unsupported-callback": () => fail("unsupported browser"),
          "before-interactive-callback": () => {
            clearTimeout(timer);
            onAsk();
          },
        });
      }, reject);
    });
  } finally {
    clearTimeout(timer);
    if (widget) turnstile?.remove(widget);
  }
}
