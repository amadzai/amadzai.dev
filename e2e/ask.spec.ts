import { expect, test, type Page } from "@playwright/test";
import {
  event,
  fakeReplies,
  fakeSettings,
  fakeTurnstile,
  LULU,
  reply,
  streamReplies,
} from "./lulu";

const chat = (page: Page) =>
  page.getByRole("dialog", { name: "Chat with Lulu" });
const log = (page: Page) => chat(page).getByRole("log");
const message = (page: Page) =>
  chat(page).getByRole("textbox", { name: "Message" });
const send = (page: Page) => chat(page).getByRole("button", { name: "Send" });
// What a screen reader is told.
const announced = (page: Page) => chat(page).getByRole("status");
const failure = (page: Page) =>
  log(page).getByText("Oops, something went wrong. Please try again.");
const waiting = (page: Page) => log(page).locator("[data-waiting]");

const open = async (page: Page) => {
  await page.goto("/");
  await page.locator("#chat-button").click();
  await expect(chat(page).getByRole("listitem")).toHaveCount(2);
};

const ask = async (page: Page, question: string) => {
  await message(page).fill(question);
  await message(page).press("Enter");
};

// A promise the test settles when it is ready.
const held = () => {
  let release!: () => void;
  const until = new Promise<void>((resolve) => (release = resolve));
  return { until, release };
};

const distanceFromEnd = (page: Page) =>
  log(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);

test.beforeEach(({ page }) => fakeSettings(page));

for (const [name, submit] of [
  ["Enter", (page: Page) => message(page).press("Enter")],
  ["Send", (page: Page) => send(page).click()],
] as const) {
  test(`${name} sends the message, Lulu juggles while they wait, and the answer takes her place`, async ({
    page,
  }) => {
    const { until, release } = held();
    const asked = await fakeReplies(page, { body: reply("On MCPs."), until });
    await open(page);
    await message(page).fill("  What is Amad working on?  ");
    await submit(page);

    // The message shows at once, in place of the greeting, and the box is empty again.
    await expect(
      log(page).getByText("What is Amad working on?", { exact: true }),
    ).toBeVisible();
    await expect(log(page).getByText("Hi, I'm Lulu")).toHaveCount(0);
    await expect(message(page)).toHaveValue("");
    await expect(waiting(page).locator("img")).toHaveCount(2);

    release();
    await expect(log(page).getByText("On MCPs.")).toBeVisible();
    await expect(waiting(page)).toHaveCount(0);
    expect(asked).toEqual([
      {
        turns: [{ role: "visitor", content: "What is Amad working on?" }],
        token: undefined,
      },
    ]);
  });
}

test("a suggested question sends itself, and typing can go on", async ({
  page,
}) => {
  const asked = await fakeReplies(page, { body: reply("He rides.") });
  await open(page);
  await chat(page)
    .getByRole("button", { name: "What does Amad do outside work?" })
    .click();
  await expect(log(page).getByText("He rides.")).toBeVisible();
  expect(asked[0].turns).toEqual([
    { role: "visitor", content: "What does Amad do outside work?" },
  ]);
  await expect(message(page)).toBeFocused();
});

test("does nothing with an empty message, and stops at lulu's message limit", async ({
  page,
}) => {
  const asked = await fakeReplies(page, { body: reply("Hi") });
  await open(page);
  await message(page).fill("   ");
  await send(page).click();
  await expect(log(page).getByText("Hi, I'm Lulu")).toBeVisible();

  await message(page).fill("");
  await message(page).pressSequentially("a".repeat(125));
  await expect(message(page)).toHaveValue("a".repeat(120));
  expect(asked).toEqual([]);
});

test("answers one question at a time, and keeps what is typed meanwhile", async ({
  page,
}) => {
  const { until, release } = held();
  const asked = await fakeReplies(
    page,
    { body: reply("First answer."), until },
    { body: reply("Second answer.") },
  );
  await open(page);
  await ask(page, "First?");
  await expect(waiting(page)).toBeVisible();
  await expect(send(page)).toHaveAttribute("aria-disabled", "true");
  await ask(page, "Second?");
  await expect(message(page)).toHaveValue("Second?");
  await expect(log(page).getByText("Second?")).toHaveCount(0);

  release();
  await expect(log(page).getByText("First answer.")).toBeVisible();
  await expect(send(page)).toHaveAttribute("aria-disabled", "false");
  await message(page).press("Enter");
  await expect(log(page).getByText("Second answer.")).toBeVisible();
  expect(asked).toHaveLength(2);
  await expect(log(page)).toContainText(
    /First\?\s*First answer\.\s*Second\?\s*Second answer\./,
  );
});

test("shows the answer as it is written, and announces it once, when finished", async ({
  page,
}) => {
  const write = await streamReplies(page);
  await open(page);
  await ask(page, "What is Amad working on?");
  await write(event("text", { text: "On MCPs" }));
  await expect(log(page).getByText("On MCPs", { exact: true })).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);
  await expect(announced(page)).toBeEmpty();
  // The log itself stays quiet: it would read out every piece.
  await expect(log(page)).toHaveAttribute("aria-live", "off");

  await write(
    event("text", { text: " and <b>gateways</b>." }) +
      event("done", { kind: "answered" }),
  );
  // Plain text, whatever it holds.
  await expect(log(page)).toContainText("On MCPs and <b>gateways</b>.");
  await expect(announced(page)).toHaveText("On MCPs and <b>gateways</b>.");
});

test("follows new text, but not once the visitor scrolls up", async ({
  page,
}) => {
  const write = await streamReplies(page);
  await open(page);
  await ask(page, "Tell me everything.");
  const lines = (count: number) =>
    event("text", { text: "One more line.\n".repeat(count) });
  await write(lines(60));
  await expect.poll(() => distanceFromEnd(page)).toBeLessThan(2);
  await write(lines(5));
  await expect.poll(() => distanceFromEnd(page)).toBeLessThan(2);

  await log(page).hover();
  await page.mouse.wheel(0, -400);
  await expect.poll(() => distanceFromEnd(page)).toBeGreaterThan(300);
  const before = await log(page).evaluate((el) => el.scrollTop);
  await write(lines(5) + event("done", { kind: "answered" }));
  await expect(announced(page)).not.toBeEmpty();
  expect(await log(page).evaluate((el) => el.scrollTop)).toBe(before);

  // Their next message brings them back down.
  await ask(page, "Thanks!");
  await expect.poll(() => distanceFromEnd(page)).toBeLessThan(2);
});

for (const [failing, broken] of [
  ["answers with an error", { status: 503, body: "{}" }],
  ["stops partway", { body: event("text", { text: "He is wor" }) }],
] as const) {
  test(`when lulu ${failing}, says so and lets the visitor send again`, async ({
    page,
  }) => {
    await fakeReplies(page, broken, { body: reply("On MCPs.") });
    await open(page);
    await ask(page, "First try?");
    await expect(failure(page)).toBeVisible();
    await expect(announced(page)).toContainText(
      "Oops, something went wrong. Please try again.",
    );
    await expect(waiting(page)).toHaveCount(0);
    await expect(log(page).getByText("First try?")).toBeVisible();

    await ask(page, "Second try?");
    await expect(log(page).getByText("On MCPs.")).toBeVisible();
  });
}

test("keeps the conversation when it is closed and opened again", async ({
  page,
}) => {
  await fakeReplies(page, { body: reply("On MCPs.") });
  await open(page);
  await ask(page, "What is Amad working on?");
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("#chat-button").click();
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
});

test("the yarn ball stays well below the message as it bounces", async ({
  page,
}) => {
  await fakeReplies(page, { until: new Promise(() => {}) });
  await open(page);
  await ask(page, "Hello?");
  const gap = () =>
    log(page).evaluate((el) => {
      const ball = el.querySelector("[data-waiting] .ball")!;
      const { top, height } = ball.getBoundingClientRect();
      // The ball starts 2.5% down its picture.
      return (
        top +
        height * 0.025 -
        el.querySelector(".visitor")!.getBoundingClientRect().bottom
      );
    });
  // More than one full bounce.
  for (let i = 0; i < 24; i++) {
    expect(await gap()).toBeGreaterThan(20);
    await page.waitForTimeout(100);
  }
});

test("the yarn ball bounces apart from Lulu, and both stop with reduced motion", async ({
  page,
}) => {
  await fakeReplies(page, { until: new Promise(() => {}) });
  await open(page);
  await ask(page, "Hello?");
  const [cat, ball] = [0, 1].map((n) => waiting(page).locator("img").nth(n));
  const motion = (picture: typeof cat) =>
    picture.evaluate((el) => getComputedStyle(el).animationName);
  expect(await motion(ball)).not.toBe("none");
  expect(await motion(cat)).not.toBe("none");
  expect(await motion(ball)).not.toBe(await motion(cat));

  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await motion(ball)).toBe("none");
  expect(await motion(cat)).toBe("none");
});

test.describe("with a bot check", () => {
  test.beforeEach(({ page }) =>
    fakeSettings(page, { turnstile_site_key: "site-key" }),
  );

  test("sends a new token with every message, within the security policy", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const violations: string[] = [];
      Object.assign(window, { violations });
      document.addEventListener("securitypolicyviolation", (event) =>
        violations.push(`${event.violatedDirective} ${event.blockedURI}`),
      );
    });
    await fakeTurnstile(page, "asks");
    const asked = await fakeReplies(
      page,
      { body: reply("One.") },
      { body: reply("Two.") },
    );
    await open(page);
    const check = chat(page).frameLocator('iframe[title="Bot check"]');
    for (const [question, answer] of [
      ["First?", "One."],
      ["Second?", "Two."],
    ]) {
      await ask(page, question);
      await check.getByRole("button", { name: "I am human" }).click();
      await expect(log(page).getByText(answer)).toBeVisible();
      await expect(chat(page).locator("iframe")).toHaveCount(0);
    }
    expect(asked.map(({ token }) => token)).toEqual(["token-1", "token-2"]);
    expect(
      await page.evaluate(
        () => (window as unknown as { violations: string[] }).violations,
      ),
    ).toEqual([]);
  });

  test("shows nothing when Cloudflare doesn't need the visitor", async ({
    page,
  }) => {
    await fakeTurnstile(page);
    const { until, release } = held();
    const asked = await fakeReplies(page, { body: reply("One."), until });
    await open(page);
    await ask(page, "First?");
    await expect.poll(() => asked).toHaveLength(1);
    await expect(chat(page).locator("iframe")).toHaveCount(0);
    await expect(log(page).getByText("Are you a human?")).toBeHidden();
    release();
    await expect(log(page).getByText("One.")).toBeVisible();
  });

  test("a check the visitor must do is in view and fits, even on the smallest phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await fakeTurnstile(page, "asks");
    await fakeReplies(page, { body: reply("One.") });
    await open(page);
    await ask(page, "First?");
    // Lulu says what it is for, and it wears the Chat's frame.
    await expect(
      log(page).getByText("I'm a cat. Are you a human?"),
    ).toBeVisible();
    await expect(chat(page).locator("iframe")).toHaveCSS(
      "border-top-width",
      "3px",
    );
    await expect(chat(page).locator("iframe")).toHaveAttribute("height", "140");
    await expect(chat(page).locator("iframe")).toBeInViewport({ ratio: 1 });
    // With what they asked still in view.
    await expect(log(page).getByText("First?")).toBeInViewport({ ratio: 1 });
    await expect(announced(page)).not.toBeEmpty();
  });

  for (const behaviour of ["fails", "blocked"] as const) {
    test(`when the check ${behaviour === "fails" ? "fails" : "can't load"}, says so, sends nothing, and the next try can pass`, async ({
      page,
    }) => {
      await fakeTurnstile(page, behaviour);
      const asked = await fakeReplies(page, { body: reply("One.") });
      await open(page);
      await ask(page, "First?");
      await expect(failure(page)).toBeVisible();
      expect(asked).toEqual([]);

      if (behaviour === "fails") return;
      await page.unroute("https://challenges.cloudflare.com/**");
      await fakeTurnstile(page);
      await ask(page, "Second?");
      await expect(log(page).getByText("One.")).toBeVisible();
    });
  }
});

test("without a site key, never loads the bot check", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await fakeReplies(page, { body: reply("On MCPs.") });
  await open(page);
  await ask(page, "What is Amad working on?");
  await expect(log(page).getByText("On MCPs.")).toBeVisible();
  const elsewhere = requests.filter(
    (url) => new URL(url).origin !== new URL(page.url()).origin,
  );
  expect(new Set(elsewhere)).toEqual(
    new Set([`${LULU}/config`, `${LULU}/chat`]),
  );
});
