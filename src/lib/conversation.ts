import { isTextList, type Ending } from "./reply";

const STORAGE_KEY = "chat";

// How lulu answered, and all of her text. A failure is an `error`, with whatever had arrived.
export interface Reply extends Ending {
  text: string;
}

export interface Exchange extends Reply {
  question: string;
}

export interface Turn {
  role: "visitor" | "assistant";
  content: string;
}

interface Memory {
  isOpen: boolean;
  exchanges: Exchange[];
}

// The turns to send with a question. lulu's input guard reads the whole conversation, so a declined message
// left in could have every later one declined too. lulu cuts a long conversation herself, but rejects an empty turn.
export const turnsFor = (exchanges: Exchange[], question: string): Turn[] => [
  ...exchanges
    .filter(
      ({ kind, text }) =>
        (kind === "answered" || kind === "unknown") && text.trim(),
    )
    .flatMap(({ question, text }): Turn[] => [
      { role: "visitor", content: question },
      { role: "assistant", content: text },
    ]),
  { role: "visitor", content: question },
];

// Keeps the Chat for the next page in this tab, and says whether that worked.
// The browser forgets it when the tab closes.
export function remember(memory: Memory): boolean {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
    return true;
  } catch (error) {
    // Blocked or full: only the memory between pages is lost.
    console.warn("Couldn't keep the conversation.", error);
    return false;
  }
}

// The Chat as the last page left it, or a new one when nothing readable is stored.
export function recall(): Memory {
  try {
    const memory: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY)!);
    if (isMemory(memory)) return memory;
  } catch {
    // Blocked, or not JSON.
  }
  return { isOpen: false, exchanges: [] };
}

const isMemory = (value: unknown): value is Memory => {
  const { isOpen, exchanges } = (value ?? {}) as Partial<Memory>;
  return (
    typeof isOpen === "boolean" &&
    Array.isArray(exchanges) &&
    exchanges.every(isExchange)
  );
};

const isExchange = (value: unknown): value is Exchange => {
  const { question, kind, text, questions } = (value ??
    {}) as Partial<Exchange>;
  return isTextList([question, kind, text]) && isTextList(questions);
};
