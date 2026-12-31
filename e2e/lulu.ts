import type { Page } from "@playwright/test";

export const LULU = "https://lulu.amadzai.dev";

const settings = {
  assistant_name: "Lulu",
  owner_name: "Amad",
  suggested_questions: [
    "What is Amad working on now?",
    "What does Amad do outside work?",
  ],
  contact: { label: "Book a call", url: "https://cal.com/amadzai" },
  limits: { message_chars: 120, turns: 6 },
};

const headers = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
};

// Answers lulu's settings request at the network edge, so the tests never reach the real one.
export async function fakeSettings(
  page: Page,
  extra: { turnstile_site_key?: string } = {},
): Promise<void> {
  await page.route(`${LULU}/config`, (route) =>
    route.fulfill({ json: { ...settings, ...extra }, headers }),
  );
}

export const event = (name: string, data: object) =>
  `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

export const reply = (text: string, kind = "answered", extra: object = {}) =>
  event("text", { text }) + event("done", { kind, ...extra });

interface Question {
  turns: unknown;
  token: string | undefined;
}

// Answers each message with the next of the given replies, the last one from then on. A reply can wait for `until`.
// Returns what the page sent, as it arrives.
export async function fakeReplies(
  page: Page,
  ...replies: { body?: string; status?: number; until?: Promise<unknown> }[]
): Promise<Question[]> {
  const asked: Question[] = [];
  await page.route(`${LULU}/chat`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 200, headers });
    asked.push({
      turns: request.postDataJSON().turns,
      token: request.headers()["x-turnstile-token"],
    });
    const { until, body, status } =
      replies[Math.min(asked.length, replies.length) - 1];
    await until;
    await route.fulfill({
      status,
      body,
      headers: { ...headers, "content-type": "text/event-stream" },
    });
  });
  return asked;
}

// A reply the test writes piece by piece, which a faked response can't do: that one arrives whole.
// Call before the page loads. The page's own code reads it as it would the real one.
export async function streamReplies(page: Page) {
  await page.addInitScript((url) => {
    const real = window.fetch;
    window.fetch = async (input, init) => {
      if (input !== url) return real(input, init);
      const body = new ReadableStream({
        start: (stream) => void Object.assign(window, { stream }),
      });
      return new Response(body);
    };
  }, `${LULU}/chat`);
  return async (text: string) => {
    await page.waitForFunction(() => "stream" in window);
    await page.evaluate(
      (text) =>
        (
          window as unknown as {
            stream: ReadableStreamDefaultController<Uint8Array>;
          }
        ).stream.enqueue(new TextEncoder().encode(text)),
      text,
    );
  };
}

const CLOUDFLARE = "https://challenges.cloudflare.com";

// Cloudflare's bot check, faked at the network edge. It gives token-1, token-2 and so on.
// "asks" shows the visitor a frame with a button first; "fails" never gives a token; "blocked" can't be loaded.
export async function fakeTurnstile(
  page: Page,
  behaviour: "passes" | "asks" | "fails" | "blocked" = "passes",
): Promise<void> {
  await page.route(`${CLOUDFLARE}/**`, (route) => {
    if (behaviour === "blocked") return route.abort();
    if (route.request().resourceType() === "document")
      return route.fulfill({
        contentType: "text/html",
        body: `<button onclick="parent.postMessage('human', '*')">I am human</button>`,
      });
    return route.fulfill({
      contentType: "text/javascript",
      body: `(${install})(${JSON.stringify(behaviour)}, ${JSON.stringify(CLOUDFLARE)})`,
    });
  });
}

function install(behaviour: string, origin: string) {
  let count = 0;
  Object.assign(window, {
    turnstile: {
      render(
        container: HTMLElement,
        options: Record<string, (value?: string) => void>,
      ) {
        const pass = () => options.callback(`token-${++count}`);
        if (behaviour === "passes") setTimeout(pass);
        if (behaviour === "fails")
          setTimeout(() => options["error-callback"]("300010"));
        if (behaviour === "asks") {
          const frame = document.createElement("iframe");
          frame.title = "Bot check";
          // Cloudflare's own sizes.
          const isCompact = (options as { size?: unknown }).size === "compact";
          frame.width = isCompact ? "150" : "300";
          // It says it asks before it has grown to its height.
          frame.height = "0";
          setTimeout(() => (frame.height = isCompact ? "140" : "65"), 100);
          frame.src = `${origin}/check`;
          container.append(frame);
          window.addEventListener("message", pass, { once: true });
          options["before-interactive-callback"]();
        }
        return "widget";
      },
      remove() {},
    },
  });
}
