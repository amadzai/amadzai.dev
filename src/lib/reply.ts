export interface Ending {
  kind: string;
  // To offer next. Only a declined message comes with some.
  questions: string[];
}

// Reads one reply from lulu: a stream of server-sent events, `text` pieces and then one `done`.
// Hands over each piece as it arrives and returns how the reply ended. Throws when the stream ends without `done`.
export async function readReply(
  body: ReadableStream<Uint8Array>,
  onText: (piece: string) => void,
): Promise<Ending> {
  const reader = body.getReader();
  // Holds back a character cut between chunks until the rest of it arrives.
  const decoder = new TextDecoder();
  let unread = "";
  let event = "";
  let data = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error("lulu's reply ended without a done event");
      const lines = (unread + decoder.decode(value, { stream: true })).split(
        "\n",
      );
      unread = lines.pop()!;
      for (const line of lines.map((line) => line.replace(/\r$/, ""))) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        // lulu's data is JSON, so it is always a single line.
        else if (line.startsWith("data:")) data = line.slice(5);
        else if (line === "") {
          if (event === "text") onText(stringIn(data, "text"));
          if (event === "done") return endingIn(data);
          event = data = "";
        }
      }
    }
  } finally {
    // Closes the connection when this stops early; there is nothing left to do if that fails.
    reader.cancel().catch(() => {});
  }
}

const stringIn = (data: string, key: string): string => {
  const value: unknown = JSON.parse(data)?.[key];
  if (typeof value !== "string")
    throw new Error(`lulu's reply: an event without its ${key}`);
  return value;
};

const endingIn = (data: string): Ending => {
  const kind = stringIn(data, "kind");
  const questions: unknown = JSON.parse(data).suggested_questions ?? [];
  if (!isTextList(questions))
    throw new Error("lulu's reply: questions the Chat can't read");
  return { kind, questions };
};

export const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");
