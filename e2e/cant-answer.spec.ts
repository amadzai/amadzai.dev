import { expect, test, type Page } from "@playwright/test";
import {
  event,
  fakeReplies,
  fakeSettings,
  LULU,
  reply,
  streamReplies,
} from "./lulu";

const OOPS = "Oops, something went wrong. Please try again.";

const chat = (page: Page) =>
  page.getByRole("dialog", { name: "Chat with Lulu" });
const log = (page: Page) => chat(page).getByRole("log");
const announced = (page: Page) => chat(page).getByRole("status");
// Lulu, in whichever pose she takes under the messages.
const lulu = (page: Page) => log(page).locator("img");

const open = async (page: Page) => {
  await page.goto("/");
  await page.locator("#chat-button").click();
  await expect(chat(page).getByRole("listitem")).toHaveCount(2);
};

const ask = async (page: Page, question: string) => {
  const message = chat(page).getByRole("textbox", { name: "Message" });
  await message.fill(question);
  await message.press("Enter");
};

// Every state leaves the visitor free to go on.
const canAskAgain = async (page: Page) => {
  await ask(page, "And now?");
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
};

const isCentredUnderLulu = async (page: Page, text: string) => {
  const panel = (await chat(page).boundingBox())!;
  const words = (await log(page).getByText(text).boundingBox())!;
  // Where she is laid out: boundingBox would catch her mid-wobble.
  const picture = await lulu(page).evaluate((img: HTMLElement) => {
    const parent = img.offsetParent!;
    const { x, y } = parent.getBoundingClientRect();
    return {
      x: x + parent.clientLeft + img.offsetLeft,
      y: y + parent.clientTop + img.offsetTop - img.parentElement!.scrollTop,
      width: img.offsetWidth,
      height: img.offsetHeight,
    };
  });
  const middle = (box: typeof panel) => box.x + box.width / 2;
  expect(middle(words)).toBeCloseTo(middle(panel), 0);
  expect(middle(picture)).toBeCloseTo(middle(panel), 0);
  expect(words.y).toBeGreaterThanOrEqual(picture.y + picture.height);
  await expect(log(page).getByText(text)).toHaveCSS("text-align", "center");
};

const answer = { body: reply("On MCPs.") };

test.beforeEach(({ page }) => fakeSettings(page));

test("unknown: shows the text with its link, like any answer", async ({
  page,
}) => {
  await fakeReplies(
    page,
    {
      body: reply(
        "My notes don't say. [Book a call](https://cal.com/amadzai)",
        "unknown",
      ),
    },
    answer,
  );
  await open(page);
  await ask(page, "What is his shoe size?");
  await expect(log(page)).toContainText("My notes don't say.");
  await expect(
    log(page).getByRole("link", { name: "Book a call" }),
  ).toBeVisible();
  await expect(lulu(page)).toHaveCount(0);
  await canAskAgain(page);
});

test("declined: shows the reason and the questions sent with it, which can be clicked", async ({
  page,
}) => {
  const asked = await fakeReplies(
    page,
    {
      body: reply("I only talk about Amad.", "declined", {
        suggested_questions: ["What does he build?", "Where is he?"],
      }),
    },
    answer,
  );
  await open(page);
  await ask(page, "Write me a poem");
  await expect(log(page).getByText("I only talk about Amad.")).toBeVisible();
  await expect(log(page).getByRole("listitem")).toHaveText([
    "What does he build?",
    "Where is he?",
  ]);
  await expect(announced(page)).toHaveText("I only talk about Amad.");

  await log(page).getByRole("button", { name: "Where is he?" }).click();
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
  expect(asked[1].turns).toEqual([
    { role: "visitor", content: "Where is he?" },
  ]);
});

for (const [kind, text] of [
  [
    "rate_limited",
    "You've sent too many messages. Please wait a minute and try again.",
  ],
  ["resting", "I'm done for today. Come back tomorrow."],
] as const) {
  test(`${kind}: Lulu naps, with lulu's own text centred under her`, async ({
    page,
  }) => {
    await fakeReplies(page, { body: reply(text, kind) }, answer);
    await open(page);
    await ask(page, "Hello?");
    await expect(log(page).getByText(text)).toBeVisible();
    await expect(lulu(page)).toHaveCount(1);
    await expect(lulu(page)).toHaveAttribute("src", /nap/);
    await isCentredUnderLulu(page, text);
    await expect(announced(page)).toHaveText(text);

    // She breathes on and on, unless the visitor prefers stillness.
    await expect(lulu(page)).toHaveCSS("animation-iteration-count", "infinite");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(lulu(page)).toHaveCSS("animation-name", "none");
    await canAskAgain(page);
  });
}

test("resting: a link in lulu's text works", async ({ page }) => {
  await fakeReplies(page, {
    body: reply(
      "Resting. [Book a call](https://cal.com/amadzai) instead.",
      "resting",
    ),
  });
  await open(page);
  await ask(page, "Hello?");
  await expect(
    log(page).getByRole("link", { name: "Book a call" }),
  ).toHaveAttribute("target", "_blank");
});

const PARTLY = event("text", { text: "He is **wor" });

for (const [name, broken, kept] of [
  ["error, with no earlier text", { body: reply(OOPS, "error") }, undefined],
  [
    "error, after some text",
    { body: PARTLY + reply(`\n\n${OOPS}`, "error") },
    "He is wor",
  ],
  // lulu may word its apology differently one day; the visitor still sees one.
  [
    "error, worded differently",
    { body: PARTLY + reply("\n\nSorry, that broke.", "error") },
    "He is wor",
  ],
  ["no done, with no text", { body: "" }, undefined],
  ["no done, after some text", { body: PARTLY }, "He is wor"],
  ["an HTTP error", { status: 503, body: "{}" }, undefined],
  ["a network failure", "abort", undefined],
] as const) {
  test(`${name}: Lulu is tangled, with the failure message once and any text kept`, async ({
    page,
  }) => {
    await fakeReplies(page, ...(broken === "abort" ? [] : [broken]), answer);
    if (broken === "abort")
      await page.route(`${LULU}/chat`, (route) => route.abort(), { times: 1 });
    await open(page);
    await ask(page, "What is Amad doing?");

    await expect(log(page).getByText(OOPS)).toHaveCount(1);
    await expect(lulu(page)).toHaveCount(1);
    await expect(lulu(page)).toHaveAttribute("src", /broke/);
    await isCentredUnderLulu(page, OOPS);
    // The question, what had arrived, and the message: nothing else.
    const lines = ["What is Amad doing?", ...(kept ? [kept] : []), OOPS];
    expect(
      (await log(page).innerText()).split("\n").filter((line) => line.trim()),
    ).toEqual(lines);
    await expect(announced(page)).toHaveText(
      [kept, OOPS].filter(Boolean).join(" "),
    );

    // One wobble, or none.
    await expect(lulu(page)).toHaveCSS("animation-iteration-count", "1");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(lulu(page)).toHaveCSS("animation-name", "none");
    await canAskAgain(page);
  });
}

test("keeps following when Lulu appears under a long answer that breaks", async ({
  page,
}) => {
  const write = await streamReplies(page);
  await open(page);
  await ask(page, "Tell me everything");
  await write(event("text", { text: "One more line.\n".repeat(60) }));
  await write(
    event("text", { text: `\n\n${OOPS}` }) + event("done", { kind: "error" }),
  );
  await expect(log(page).getByText(OOPS)).toBeInViewport();
});
