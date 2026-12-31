import { expect, test, type Page } from "@playwright/test";
import { event, fakeReplies, fakeSettings, reply, streamReplies } from "./lulu";

const OOPS = "Oops, something went wrong. Please try again.";
const GREETING = "Hi, I'm Lulu";

const chat = (page: Page) =>
  page.getByRole("dialog", { name: "Chat with Lulu" });
const log = (page: Page) => chat(page).getByRole("log");
const button = (page: Page) => page.locator("#chat-button");

const open = async (page: Page) => {
  await page.goto("/");
  await button(page).click();
  await expect(chat(page).getByRole("listitem")).toHaveCount(2);
};

const ask = async (page: Page, question: string) => {
  const message = chat(page).getByRole("textbox", { name: "Message" });
  await message.fill(question);
  await message.press("Enter");
};

const visitor = (content: string) => ({ role: "visitor", content });
const assistant = (content: string) => ({ role: "assistant", content });

// Whatever goes wrong with the memory, the page itself reports no error.
let errors: Error[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on("pageerror", (error) => errors.push(error));
  await fakeSettings(page);
});
test.afterEach(() => expect(errors).toEqual([]));

test("a follow-up is sent with the answered and unknown exchanges before it, and no others", async ({
  page,
}) => {
  const asked = await fakeReplies(
    page,
    { body: reply("On **MCPs**.") },
    { body: reply("I only talk about Amad.", "declined") },
    { body: reply("My notes don't say.", "unknown") },
    { body: reply("Too many messages.", "rate_limited") },
    { body: reply("Done for today.", "resting") },
    { body: event("text", { text: "He is" }) + reply(`\n\n${OOPS}`, "error") },
    { body: event("text", { text: "He was" }) },
    { status: 503, body: "{}" },
    // lulu rejects a conversation with an empty turn.
    { body: event("done", { kind: "answered" }) },
    { body: reply("At last.") },
  );
  await open(page);
  for (let n = 1; n <= 10; n++) {
    await ask(page, `Question ${n}?`);
    await expect.poll(() => asked.length).toBe(n);
    await expect(
      chat(page).getByRole("button", { name: "Send" }),
    ).toHaveAttribute("aria-disabled", "false");
  }
  expect(asked[1].turns).toEqual([
    visitor("Question 1?"),
    assistant("On **MCPs**."),
    visitor("Question 2?"),
  ]);
  expect(asked[9].turns).toEqual([
    visitor("Question 1?"),
    assistant("On **MCPs**."),
    visitor("Question 3?"),
    assistant("My notes don't say."),
    visitor("Question 10?"),
  ]);
});

test("the next page shows the same conversation, with its non-answers, and goes on from it", async ({
  page,
}) => {
  const asked = await fakeReplies(
    page,
    { body: reply("On **MCPs**.") },
    {
      body: reply("I only talk about Amad.", "declined", {
        suggested_questions: ["Where is he?"],
      }),
    },
    { body: reply("Too many messages.", "rate_limited") },
    { body: event("text", { text: "He is" }) + reply(`\n\n${OOPS}`, "error") },
    { body: reply("In Kuala Lumpur.") },
  );
  await open(page);
  for (const [question, end] of [
    ["What is he on?", "On MCPs."],
    ["Write a poem", "I only talk about Amad."],
    ["Hello?", "Too many messages."],
    ["And now?", OOPS],
  ]) {
    await ask(page, question);
    await expect(log(page).getByText(end)).toBeVisible();
  }
  const before = await log(page).innerText();
  const pictures = () =>
    log(page)
      .locator("img")
      .evaluateAll((all) => all.map((img) => (img as HTMLImageElement).src));
  const picturesBefore = await pictures();

  await page
    .getByRole("banner")
    .getByRole("link", { name: "Projects" })
    .click();
  await expect(page).toHaveURL(/\/projects/);
  await expect(log(page).getByText(OOPS)).toBeInViewport();
  expect(await log(page).innerText()).toBe(before);
  expect(await pictures()).toEqual(picturesBefore);
  await expect(log(page).locator("strong")).toHaveText("MCPs");
  await expect(log(page).getByText(GREETING)).toHaveCount(0);

  await log(page).getByRole("button", { name: "Where is he?" }).click();
  await expect(log(page).getByText("In Kuala Lumpur.")).toBeVisible();
  expect(asked[4].turns).toEqual([
    visitor("What is he on?"),
    assistant("On **MCPs**."),
    visitor("Where is he?"),
  ]);
});

test("computer: open stays open without taking focus, and closed stays closed", async ({
  page,
}) => {
  await fakeReplies(page, { body: reply("On MCPs.") });
  await open(page);
  // Even before the first message.
  await page.goto("/projects");
  await expect(log(page).getByText(GREETING)).toBeVisible();
  await expect(chat(page).getByRole("listitem")).toHaveCount(2);
  await expect(page.locator("body")).toBeFocused();

  await ask(page, "What is he on?");
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
  await chat(page).getByRole("button", { name: "Close" }).click();
  await page.goto("/");
  await expect(button(page)).toBeVisible();
  await expect(chat(page)).toBeHidden();
  await button(page).click();
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
});

test("phone: starts closed, with the conversation kept", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fakeReplies(page, { body: reply("On MCPs.") });
  await open(page);
  await ask(page, "What is he on?");
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
  await page.goto("/projects");
  await expect(button(page)).toBeVisible();
  await expect(chat(page)).toBeHidden();
  await button(page).click();
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
});

test("a new tab starts afresh", async ({ page, context }) => {
  await fakeReplies(page, { body: reply("On MCPs.") });
  await open(page);
  await ask(page, "What is he on?");
  await expect(log(page).getByText("On MCPs.")).toBeVisible();

  const other = await context.newPage();
  await fakeSettings(other);
  await open(other);
  await expect(log(other).getByText(GREETING)).toBeVisible();
});

const exchange = {
  question: "What is he on?",
  kind: "answered",
  text: "On MCPs.",
  questions: [],
};

for (const [name, stored] of [
  ["not JSON", "{"],
  ["null", "null"],
  ["no exchanges", JSON.stringify({ isOpen: true })],
  ["exchanges that aren't a list", { isOpen: true, exchanges: "x" }],
  ["an empty exchange", { isOpen: true, exchanges: [exchange, null] }],
  [
    "text that isn't text",
    { isOpen: true, exchanges: [exchange, { ...exchange, text: 1 }] },
  ],
  [
    "questions that aren't text",
    { isOpen: true, exchanges: [{ ...exchange, questions: [{}] }] },
  ],
] as const) {
  test(`stored data the Chat can't read is dropped: ${name}`, async ({
    page,
  }) => {
    await page.goto("/projects");
    // Written as the next page starts: the Chat saves as this one ends.
    await page.addInitScript(
      (value) => sessionStorage.setItem("chat", value),
      typeof stored === "string" ? stored : JSON.stringify(stored),
    );
    const asked = await fakeReplies(page, { body: reply("Fine.") });
    await page.goto("/");
    await expect(chat(page)).toBeHidden();
    await button(page).click();
    await expect(log(page).getByText(GREETING)).toBeVisible();
    await ask(page, "Hello?");
    await expect(log(page).getByText("Fine.")).toBeVisible();
    expect(asked[0].turns).toEqual([visitor("Hello?")]);
  });
}

test("with storage blocked, only the memory between pages is lost", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new DOMException("Blocked", "SecurityError");
      },
    }),
  );
  const asked = await fakeReplies(page, { body: reply("On MCPs.") });
  await open(page);
  await ask(page, "What is he on?");
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
  await ask(page, "And then?");
  await expect.poll(() => asked.length).toBe(2);
  expect(asked[1].turns).toHaveLength(3);

  await page.goto("/projects");
  await expect(chat(page)).toBeHidden();
  await button(page).click();
  await expect(log(page).getByText(GREETING)).toBeVisible();
});

test("leaving mid-answer keeps the question and what had arrived, and the next page can ask again", async ({
  page,
}) => {
  const write = await streamReplies(page);
  await open(page);
  await ask(page, "What is he on?");
  await write(event("text", { text: "On MC" }));
  await expect(log(page).getByText("On MC")).toBeVisible();
  await page.goto("/projects");
  await expect(log(page).getByText("What is he on?")).toBeVisible();
  await expect(log(page).getByText("On MC")).toBeVisible();
  await expect(log(page).getByText(OOPS)).toHaveCount(1);
  await expect(log(page).locator("[data-waiting]")).toHaveCount(0);

  await ask(page, "Again?");
  await write(reply("On MCPs."));
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
});

test("going back to a page the browser kept alive shows what was said since", async ({
  page,
}) => {
  await fakeReplies(page, { body: reply("On MCPs.") });
  await open(page);
  await page.evaluate((exchange) => {
    // Playwright turns this browser cache off, so act out the steps: leave, chat elsewhere, come back.
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    sessionStorage.setItem(
      "chat",
      JSON.stringify({ isOpen: true, exchanges: [exchange] }),
    );
    // Only for the reload this causes: the old page must not save over what was said since.
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    );
  }, exchange);
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
});
