import { describe, expect, test } from "vitest";
import { readReply } from "./reply";

// A body that arrives in exactly these pieces.
const arriving = (chunks: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });

const bytes = (text: string) => new TextEncoder().encode(text);

const read = async (chunks: Uint8Array[]) => {
  const pieces: string[] = [];
  const ending = await readReply(arriving(chunks), (piece) =>
    pieces.push(piece),
  );
  return { pieces, ...ending };
};

const REPLY = `event: text
data: {"text": "Amad’s cat 🐈 "}

event: text
data: {"text": "naps.\\n\\nA lot."}

event: done
data: {"kind": "answered"}

`;
const PIECES = ["Amad’s cat 🐈 ", "naps.\n\nA lot."];

describe("readReply", () => {
  test("reads several events that arrive together", async () => {
    expect(await read([bytes(REPLY)])).toEqual({
      pieces: PIECES,
      kind: "answered",
      questions: [],
    });
  });

  for (const [name, reply] of [
    ["\\n", REPLY],
    ["\\r\\n", REPLY.replaceAll("\n", "\r\n")],
  ]) {
    test(`reads events cut at any byte, even inside a character, with ${name} line ends`, async () => {
      const all = bytes(reply);
      for (let cut = 1; cut < all.length; cut++) {
        expect(
          await read([all.slice(0, cut), all.slice(cut)]),
          `cut at byte ${cut}`,
        ).toEqual({ pieces: PIECES, kind: "answered", questions: [] });
      }
    });
  }

  test("reads events that arrive one byte at a time", async () => {
    const all = Array.from(bytes(REPLY), (byte) => Uint8Array.of(byte));
    expect(await read(all)).toEqual({
      pieces: PIECES,
      kind: "answered",
      questions: [],
    });
  });

  test("ignores comment lines, between events and inside one", async () => {
    const reply = `: ping

event: text
: ping
data: {"text": "Hi"}

: ping

event: done
data: {"kind": "unknown"}

`;
    expect(await read([bytes(reply)])).toEqual({
      pieces: ["Hi"],
      kind: "unknown",
      questions: [],
    });
  });

  test("hands over each piece as it arrives, not at the end", async () => {
    let send!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        send = controller;
      },
    });
    let arrived!: (piece: string) => void;
    const first = new Promise<string>((resolve) => (arrived = resolve));
    const reply = readReply(body, arrived);

    send.enqueue(bytes('event: text\ndata: {"text": "Hi"}\n\n'));
    expect(await first).toBe("Hi");

    // It ends at the done event, even if the connection stays open.
    send.enqueue(bytes('event: done\ndata: {"kind": "answered"}\n\n'));
    expect(await reply).toEqual({ kind: "answered", questions: [] });
  });

  for (const [name, reply] of [
    ["is empty", ""],
    ["stops after some text", 'event: text\ndata: {"text": "Hi"}\n\n'],
    ["stops inside the done event", 'event: done\ndata: {"kind": "ans'],
  ]) {
    test(`fails when the stream ${name}, with no done event`, async () => {
      await expect(read([bytes(reply)])).rejects.toThrow("done");
    });
  }

  test("reads the questions that come with a declined message", async () => {
    const reply = `event: text
data: {"text": "Ask me about Amad."}

event: done
data: {"kind": "declined", "suggested_questions": ["What now?", "Who?"]}

`;
    expect(await read([bytes(reply)])).toEqual({
      pieces: ["Ask me about Amad."],
      kind: "declined",
      questions: ["What now?", "Who?"],
    });
  });

  test("fails on an event it can't read", async () => {
    await expect(
      read([bytes("event: text\ndata: not json\n\n")]),
    ).rejects.toThrow();
    await expect(
      read([bytes('event: text\ndata: {"text": 1}\n\n')]),
    ).rejects.toThrow();
    await expect(
      read([
        bytes(
          'event: done\ndata: {"kind": "declined", "suggested_questions": [1]}\n\n',
        ),
      ]),
    ).rejects.toThrow();
  });
});
