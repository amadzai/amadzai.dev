// Reads one reply from lulu: a stream of server-sent events, `text` pieces and then one `done`.
// Hands over each piece as it arrives and returns the kind of reply. Throws when the stream ends without `done`.
export async function readReply(
  body: ReadableStream<Uint8Array>,
  onText: (piece: string) => void,
): Promise<string> {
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
          if (event === "done") return stringIn(data, "kind");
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
