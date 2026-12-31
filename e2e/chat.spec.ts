import { expect, test, type Page } from "@playwright/test";
import { finishEntrances } from "./entrances";
import { fakeReplies, fakeSettings, LULU, reply } from "./lulu";

const PHONE = { width: 375, height: 667 };

const lulu = (page: Page) => page.locator("#chat-button");
const chat = (page: Page) =>
  page.getByRole("dialog", { name: "Chat with Lulu" });
const message = (page: Page) =>
  chat(page).getByRole("textbox", { name: "Message" });
const greeting = (page: Page) => chat(page).getByText("Hi, I'm Lulu.");
const failure = (page: Page) =>
  chat(page)
    .getByRole("log")
    .getByText("Oops, something went wrong. Please try again.");

const box = async (locator: ReturnType<typeof chat>) =>
  (await locator.boundingBox())!;

test.beforeEach(({ page }) => fakeSettings(page));

for (const path of ["/", "/projects"]) {
  test(`opens on ${path} with a greeting, and the questions and message limit lulu gives`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(lulu(page)).toHaveAccessibleName("Chat with Lulu");
    await lulu(page).click();

    await expect(chat(page)).toContainText(
      /Hi, I'm Lulu\.\s*Ask me about Amad\./,
    );
    await expect(chat(page).getByRole("listitem")).toHaveText([
      "What is Amad working on now?",
      "What does Amad do outside work?",
    ]);
    await expect(message(page)).toHaveAttribute("maxlength", "120");
    await expect(
      chat(page).getByRole("button", { name: "Send" }),
    ).toBeVisible();
    await expect(failure(page)).toHaveCount(0);
  });
}

for (const [failing, respond] of [
  ["can't be reached", { abort: true }],
  ["answers with an error", { status: 503, body: "" }],
  ["sends settings the Chat can't read", { status: 200, body: "{}" }],
] as const) {
  test(`opens with the greeting when lulu ${failing}, and shows tangled Lulu only once a message fails`, async ({
    page,
  }) => {
    await page.route(`${LULU}/config`, (route) =>
      "abort" in respond
        ? route.abort()
        : route.fulfill({
            ...respond,
            headers: { "access-control-allow-origin": "*" },
          }),
    );
    await page.goto("/");
    const failed = page.waitForEvent("console", (entry) =>
      entry.text().includes("lulu's settings"),
    );
    await lulu(page).click();
    await failed;
    await expect(greeting(page)).toBeVisible();
    await expect(failure(page)).toHaveCount(0);
    await expect(chat(page).getByRole("listitem")).toHaveCount(0);

    // An empty message does nothing.
    await message(page).press("Enter");
    await expect(greeting(page)).toBeVisible();

    await message(page).fill("What is Amad working on now?");
    await chat(page).getByRole("button", { name: "Send" }).click();
    await expect(failure(page)).toBeVisible();
    await expect(greeting(page)).toHaveCount(0);
    // Centred under her.
    const panel = await box(chat(page));
    const text = await box(failure(page));
    expect(text.x + text.width / 2).toBeCloseTo(panel.x + panel.width / 2, 0);

    // What they asked stays.
    await expect(
      chat(page).getByText("What is Amad working on now?"),
    ).toBeVisible();

    // The next opening keeps it, and lulu is back.
    await chat(page).getByRole("button", { name: "Close" }).click();
    await page.unroute(`${LULU}/config`);
    await fakeSettings(page);
    await fakeReplies(page, { body: reply("On MCPs.") });
    await lulu(page).click();
    await expect(failure(page)).toBeVisible();
    await message(page).fill("And now?");
    await message(page).press("Enter");
    await expect(chat(page).getByRole("log")).toContainText("On MCPs.");
  });
}

test("asks nothing of lulu or Cloudflare, and loads none of the Chat's pictures, until it opens", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/", { waitUntil: "networkidle" });
  const before = [...requests];
  const elsewhere = (url: string) =>
    new URL(url).origin !== new URL(page.url()).origin;
  expect(before.filter(elsewhere)).toEqual([]);

  await lulu(page).click();
  await expect(chat(page).getByRole("listitem")).toHaveCount(2);
  const shown = chat(page).locator("img:visible");
  await expect
    .poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  expect(requests.filter(elsewhere)).toEqual([`${LULU}/config`]);
  // The picture in the greeting is one the closed page never asked for.
  const picture = await shown.evaluate(
    (img: HTMLImageElement) => img.currentSrc,
  );
  expect(before).not.toContain(picture);
});

test("opens without breaking the page's security policy", async ({ page }) => {
  await page.addInitScript(() => {
    const violations: string[] = [];
    Object.assign(window, { violations });
    document.addEventListener("securitypolicyviolation", (event) =>
      violations.push(`${event.violatedDirective} ${event.blockedURI}`),
    );
  });
  await page.goto("/");
  await lulu(page).click();
  await expect(chat(page).getByRole("listitem")).toHaveCount(2);

  expect(
    await page.evaluate(
      () => (window as unknown as { violations: string[] }).violations,
    ),
  ).toEqual([]);
});

test("opens when the mouse is still moving as it clicks, instead of dragging Lulu's picture", async ({
  page,
}) => {
  await page.goto("/");
  const { x, y } = await box(lulu(page));
  await page.mouse.move(x + 30, y + 40);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 55, { steps: 5 });
  await page.mouse.up();
  await expect(chat(page)).toBeVisible();
});

test("on a computer, takes the place of Lulu's button and leaves the page usable", async ({
  page,
}) => {
  await page.goto("/");
  const button = await box(lulu(page));
  await lulu(page).click();
  await expect(message(page)).toBeFocused();
  await expect(page.locator("#chat-button")).toBeHidden();
  // Down in the corner she left, but all on screen.
  const panel = await box(chat(page));
  const bottom = panel.y + panel.height;
  expect(panel.y).toBeGreaterThanOrEqual(0);
  expect(bottom).toBeGreaterThan(button.y);
  expect(bottom).toBeLessThan(button.y + button.height);

  // The page behind still answers.
  await page
    .getByRole("navigation", { name: "Contact" })
    .getByRole("button", { name: "Contact" })
    .click();
  await page.keyboard.press("Escape");
  await expect(chat(page)).toBeVisible();

  await chat(page).getByRole("button", { name: "Close" }).click();
  await expect(chat(page)).toBeHidden();
  await expect(lulu(page)).toBeVisible();
});

test("on a computer too short for the whole panel, keeps its X on screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 480 });
  await page.goto("/");
  await lulu(page).click();
  expect((await box(chat(page))).y).toBeGreaterThanOrEqual(0);
});

for (const width of [320, 375, 430])
  test(`on a phone ${width}px wide, is a smaller bubble over a page that still scrolls`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: PHONE.height });
    await page.goto("/");
    await lulu(page).click();
    await expect(chat(page).getByRole("listitem")).toHaveCount(2);
    await expect(lulu(page)).toBeHidden();

    const panel = await box(chat(page));
    expect(panel.x).toBeGreaterThanOrEqual(16);
    expect(panel.x + panel.width).toBeLessThanOrEqual(width - 16);
    // The top of the page stays in view.
    expect(panel.y).toBeGreaterThan(100);
    // A phone's keyboard would cover the questions, so the text box waits for a tap.
    await expect(message(page)).not.toBeFocused();

    await page.mouse.move(width / 2, 50);
    await page.mouse.wheel(0, 400);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
    expect(await box(chat(page))).toEqual(panel);
  });

for (const height of [390, 330])
  test(`on a phone held sideways, ${height}px high, shows Lulu and a question without scrolling`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height });
    await page.goto("/");
    await lulu(page).click();
    await expect(greeting(page)).toBeInViewport({ ratio: 1 });
    await expect(chat(page).getByRole("listitem").first()).toBeInViewport({
      ratio: 1,
    });
    // One Lulu, not two.
    await expect(chat(page).locator("img:visible")).toHaveCount(1);
    await expect(chat(page).locator("img:visible")).toBeInViewport({
      ratio: 1,
    });
  });

test("keeps what is typed when the window crosses the phone width", async ({
  page,
}) => {
  await page.goto("/");
  await lulu(page).click();
  await message(page).fill("half a question");
  await page.setViewportSize(PHONE);
  await expect(chat(page)).toBeInViewport({ ratio: 1 });
  await expect(message(page)).toHaveValue("half a question");
});

for (const [name, viewport] of [
  ["computer", { width: 1280, height: 720 }],
  ["phone", PHONE],
] as const) {
  test(`on a ${name}, Escape and the X close it and return focus to Lulu`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    for (const close of [
      () => page.keyboard.press("Escape"),
      () => chat(page).getByRole("button", { name: "Close" }).click(),
    ]) {
      await lulu(page).click();
      await expect(chat(page)).toBeVisible();
      await close();
      await expect(chat(page)).toBeHidden();
      await expect(lulu(page)).toBeFocused();
    }
  });
}

test("Escape closes only Contact when it is open over the Chat", async ({
  page,
}) => {
  await page.goto("/");
  await lulu(page).click();
  await page
    .getByRole("navigation", { name: "Contact" })
    .getByRole("button", { name: "Contact" })
    .click();
  const contact = page.getByRole("dialog", { name: "let's talk" });
  await expect(contact).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(contact).toBeHidden();
  await expect(chat(page)).toBeVisible();
});

test("the X presses in and turns red on hover, and stays pressed at its edge", async ({
  page,
}) => {
  await page.goto("/");
  await lulu(page).click();
  const close = chat(page).getByRole("button", { name: "Close" });
  const { x, y, width } = await box(close);
  // The strip the button moves off as it presses in.
  await page.mouse.move(x + width - 1, y + 1);
  await expect(close).toHaveCSS("background-color", "rgb(168, 67, 47)");
  await finishEntrances(page);
  await expect(close).toHaveCSS("translate", "-3px 3px");
});

test("shows no outline on the text box, but keeps one on buttons for keyboard use", async ({
  page,
}) => {
  await page.goto("/");
  await lulu(page).click();
  await expect(message(page)).toBeFocused();
  await expect(message(page)).toHaveCSS("outline-style", "none");

  await page.keyboard.press("Tab");
  const send = chat(page).getByRole("button", { name: "Send" });
  await expect(send).toBeFocused();
  await expect(send).toHaveCSS("outline-style", "solid");
});

for (const width of [320, 375, 768, 1024, 1440]) {
  test(`keeps Lulu clear of the footer at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

    const button = await box(lulu(page));
    const footer = await box(page.locator("footer"));
    expect(button.y).toBeGreaterThan(footer.y + footer.height);
    expect(button.x + button.width).toBeLessThanOrEqual(width);

    await lulu(page).click();
    await expect(chat(page).getByRole("listitem")).toHaveCount(2);
    const overflow = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll("#chat, #chat *")]
        .filter((el) => el.scrollWidth > el.clientWidth && el.clientWidth > 0)
        .map((el) => el.outerHTML.slice(0, 80)),
    );
    expect(overflow).toEqual([]);
  });
}

test("tangled Lulu wobbles as she appears, and stays still with reduced motion", async ({
  page,
}) => {
  await page.route(`${LULU}/config`, (route) => route.abort());
  await page.goto("/");
  await lulu(page).click();
  await message(page).fill("Hello");
  await message(page).press("Enter");
  const picture = chat(page).locator("img:visible").last();
  await expect(failure(page)).toBeVisible();
  await expect(picture).not.toHaveCSS("animation-name", "none");

  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(picture).toHaveCSS("animation-name", "none");
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("offers no Lulu button", async ({ page }) => {
    await page.goto("/");
    await expect(lulu(page)).toBeHidden();
  });
});
