import { readReply } from "./reply";

// lulu's address, set at build time in astro.config.mjs, which allows the same one in the security policy.
declare const LULU_URL: string;

// A cold start took about 6 seconds, so give up well after that.
const SETTINGS_TIMEOUT_MS = 20_000;

// lulu sends something at least every 15 seconds while it works, so a longer silence means the connection is gone.
const SILENCE_TIMEOUT_MS = 45_000;

export interface Settings {
  questions: string[];
  maxLength: number;
  // There only when lulu wants a bot check with every message.
  siteKey?: string;
}

// What the Chat needs from lulu's settings. Throws when lulu can't be reached or answers with something else.
export async function fetchSettings(): Promise<Settings> {
  const response = await fetch(`${LULU_URL}/config`, {
    signal: AbortSignal.timeout(SETTINGS_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`lulu's settings: HTTP ${response.status}`);
  const {
    suggested_questions: questions,
    limits,
    turnstile_site_key: siteKey,
  } = await response.json();
  const maxLength = limits?.message_chars;
  const isReadable =
    Array.isArray(questions) &&
    questions.every((question) => typeof question === "string") &&
    Number.isInteger(maxLength) &&
    maxLength > 0 &&
    (siteKey === undefined || typeof siteKey === "string");
  if (!isReadable) throw new Error("lulu's settings: unexpected shape");
  return { questions, maxLength, siteKey };
}

// Sends one question and hands over the answer piece by piece. Returns the kind of reply.
// Throws when lulu rejects it, can't be reached, or stops before the end.
export async function ask(
  question: string,
  token: string | undefined,
  onText: (piece: string) => void,
): Promise<string> {
  const connection = new AbortController();
  const giveUp = () => connection.abort(new Error("lulu went silent"));
  let silence = setTimeout(giveUp, SILENCE_TIMEOUT_MS);
  try {
    const response = await fetch(`${LULU_URL}/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token && { "X-Turnstile-Token": token }),
      },
      body: JSON.stringify({ turns: [{ role: "visitor", content: question }] }),
      signal: connection.signal,
    });
    if (!response.ok || !response.body)
      throw new Error(`lulu's reply: HTTP ${response.status}`);
    const heard = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, stream) {
        clearTimeout(silence);
        silence = setTimeout(giveUp, SILENCE_TIMEOUT_MS);
        stream.enqueue(chunk);
      },
    });
    return await readReply(response.body.pipeThrough(heard), onText);
  } finally {
    clearTimeout(silence);
  }
}
