// lulu's address, set at build time in astro.config.mjs, which allows the same one in the security policy.
declare const LULU_URL: string;

// A cold start took about 6 seconds, so give up well after that.
const SETTINGS_TIMEOUT_MS = 20_000;

export interface Settings {
  questions: string[];
  maxLength: number;
}

// What the Chat needs from lulu's settings. Throws when lulu can't be reached or answers with something else.
export async function fetchSettings(): Promise<Settings> {
  const response = await fetch(`${LULU_URL}/config`, {
    signal: AbortSignal.timeout(SETTINGS_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`lulu's settings: HTTP ${response.status}`);
  const { suggested_questions: questions, limits } = await response.json();
  const maxLength = limits?.message_chars;
  const isReadable =
    Array.isArray(questions) &&
    questions.every((question) => typeof question === "string") &&
    Number.isInteger(maxLength) &&
    maxLength > 0;
  if (!isReadable) throw new Error("lulu's settings: unexpected shape");
  return { questions, maxLength };
}
