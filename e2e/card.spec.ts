import { expect, test, type Page } from "@playwright/test";
import { fakeSettings } from "./lulu";

const SOURCE = "https://github.com/amadzai/lulu";

const card = (page: Page) =>
  page.getByRole("article").filter({
    has: page.getByRole("heading", { name: "lulu", exact: true }),
  });
const control = (page: Page) =>
  card(page).getByRole("button", { name: "Chat with Lulu" });
const chat = (page: Page) => page.locator("#chat");
const message = (page: Page) =>
  chat(page).getByRole("textbox", { name: "Message" });
const meow = (page: Page) => chat(page).getByText("meow", { exact: true });
const cover = (page: Page) => card(page).locator("img");

// Above the panel, which covers part of the card's column on narrower windows.
const clickCover = (page: Page) =>
  cover(page).click({ force: true, position: { x: 20, y: 20 } });

test.beforeEach(async ({ page, context }) => {
  await fakeSettings(page);
  await context.route(/github\.com/, (route) => route.fulfill({ body: "" }));
});

for (const path of ["/", "/projects"]) {
  for (const [name, click] of [
    ["its Chat with Lulu button", (page: Page) => control(page).click()],
    ["anywhere on the card", clickCover],
  ] as const) {
    test(`on ${path}, ${name} opens the Chat, and closing returns to the card`, async ({
      page,
      context,
    }) => {
      await page.goto(path);
      await click(page);
      await expect(chat(page)).toContainText("Hi, I'm Lulu");
      await expect(message(page)).toBeFocused();
      expect(context.pages()).toHaveLength(1);

      // The page stays where the visitor has scrolled to since.
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      const scrolled = await page.evaluate(() => scrollY);
      await chat(page).getByRole("button", { name: "Close" }).click();
      await expect(control(page)).toBeFocused();
      expect(await page.evaluate(() => scrollY)).toBe(scrolled);
    });
  }
}

test("works by keyboard, right after the card's GitHub link", async ({
  page,
}) => {
  await page.goto("/");
  await card(page).getByRole("link", { name: "GitHub" }).focus();
  await page.keyboard.press("Tab");
  await expect(control(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(message(page)).toBeFocused();
});

test("works on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/");
  await control(page).click();
  await expect(chat(page)).toBeVisible();
  // Tapped again, she answers without bringing up the keyboard.
  await control(page).evaluate((el: HTMLElement) => el.click());
  await expect(meow(page)).toBeInViewport({ ratio: 1 });
  await expect(message(page)).not.toBeFocused();
  await chat(page).getByRole("button", { name: "Close" }).click();
  await expect(control(page)).toBeFocused();
});

test("GitHub still opens GitHub, and so does the card with Ctrl or Cmd", async ({
  page,
  context,
}) => {
  await page.goto("/");
  for (const click of [
    () => card(page).getByRole("link", { name: "GitHub" }).click(),
    () => cover(page).click({ force: true, modifiers: ["ControlOrMeta"] }),
  ]) {
    const opened = context.waitForEvent("page");
    await click();
    await expect(await opened).toHaveURL(SOURCE);
  }
  await expect(chat(page)).toBeHidden();
});

test("with the Chat open, the panel shakes with a meow, every time, and keeps the conversation", async ({
  page,
}) => {
  await page.goto("/");
  await clickCover(page);
  await expect(message(page)).toBeFocused();
  await expect(meow(page)).toBeHidden();
  await message(page).fill("half a question");

  for (let i = 0; i < 2; i++) {
    const shaken = chat(page).evaluate(
      (el) =>
        new Promise<void>((resolve) =>
          el.addEventListener("animationstart", ({ target }) => {
            if (target === el) resolve();
          }),
        ),
    );
    await clickCover(page);
    await shaken;
    await expect(meow(page)).toBeVisible();
    // A screen reader hears the text box instead, which takes focus.
    await expect(meow(page)).toHaveAttribute("aria-hidden", "true");
    await expect(message(page)).toBeFocused();
  }
  await expect(message(page)).toHaveValue("half a question");
  await expect(meow(page)).toBeHidden();
});

test("a meow doesn't outlast the panel", async ({ page }) => {
  await page.goto("/");
  await clickCover(page);
  await clickCover(page);
  await expect(meow(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await clickCover(page);
  await expect(chat(page)).toBeVisible();
  // Checked once: waiting would let it time out by itself.
  expect(await meow(page).isHidden()).toBe(true);
});

test("with reduced motion, shows the meow without shaking", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await clickCover(page);
  await clickCover(page);
  await expect(meow(page)).toBeVisible();
  await expect(meow(page)).toHaveCSS("animation-name", "none");
  await expect(chat(page)).toHaveCSS("animation-name", "none");
});

for (const height of [480, 664, 700, 900]) {
  test(`in a window ${height}px high, the meow is on screen and covers no control`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await clickCover(page);
    await expect(chat(page).getByRole("listitem")).toHaveCount(2);
    await clickCover(page);
    await expect(meow(page)).toBeInViewport({ ratio: 1 });
    const said = (await meow(page).boundingBox())!;
    for (const each of await chat(page).locator("button, input").all()) {
      const box = (await each.boundingBox())!;
      const isApart =
        said.x + said.width <= box.x ||
        box.x + box.width <= said.x ||
        said.y + said.height <= box.y ||
        box.y + box.height <= said.y;
      expect(isApart).toBe(true);
    }
    // With room above, it stands clear of the panel.
    if (height === 900)
      expect(said.y + said.height).toBeLessThan(
        (await chat(page).boundingBox())!.y,
      );
  });
}

test("no other card offers the Chat", async ({ page }) => {
  await page.goto("/projects");
  await expect(page.getByRole("article").getByRole("button")).toHaveCount(1);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("the card opens GitHub, and offers no Chat", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await expect(card(page).locator("button")).toBeHidden();
    const opened = context.waitForEvent("page");
    await cover(page).click({ force: true });
    await expect(await opened).toHaveURL(SOURCE);
  });
});
