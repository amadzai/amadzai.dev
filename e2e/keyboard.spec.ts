import { expect, test, type Page } from "@playwright/test";
import { fakeReplies, fakeSettings, reply } from "./lulu";

// A phone's keyboard covers the page without resizing it: only the visual viewport shrinks, and moves down the page.
// Browsers under test have no such keyboard, so the test plays its part.
const SCREEN = { width: 393, height: 750 };
const VISIBLE = { offsetTop: 330, height: 380 };

const chat = (page: Page) => page.locator("#chat");
const message = (page: Page) =>
  chat(page).getByRole("textbox", { name: "Message" });

const setView = (page: Page, view: { offsetTop: number; height: number }) =>
  page.evaluate((view) => {
    Object.assign(window.visualViewport!, view);
    window.visualViewport!.dispatchEvent(new Event("resize"));
  }, view);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(SCREEN);
  await page.addInitScript((height) => {
    const view = Object.assign(new EventTarget(), {
      offsetTop: 0,
      scale: 1,
      height,
    });
    Object.defineProperty(window, "visualViewport", { value: view });
  }, SCREEN.height);
  await fakeSettings(page);
  await page.goto("/");
  await page.locator("#chat-button").click();
  await expect(chat(page).getByRole("listitem")).toHaveCount(2);
});

const isAboveKeyboard = async (page: Page) => {
  for (const part of [
    chat(page),
    chat(page).getByRole("button", { name: "Close" }),
    chat(page).getByRole("button", { name: "Send" }),
    message(page),
  ]) {
    const { y, height } = (await part.boundingBox())!;
    expect(y).toBeGreaterThanOrEqual(VISIBLE.offsetTop);
    expect(y + height).toBeLessThanOrEqual(VISIBLE.offsetTop + VISIBLE.height);
  }
};

test("with the keyboard open, the whole Chat fits above it, and returns to its place after", async ({
  page,
}) => {
  const before = await chat(page).boundingBox();
  await message(page).focus();
  await setView(page, VISIBLE);
  await isAboveKeyboard(page);
  // The greeting makes room for a question.
  await expect(chat(page).getByRole("listitem").first()).toBeInViewport({
    ratio: 1,
  });

  await message(page).blur();
  await setView(page, { offsetTop: 0, height: SCREEN.height });
  expect(await chat(page).boundingBox()).toEqual(before);
});

test("the end of the conversation stays in view as the keyboard opens", async ({
  page,
}) => {
  await fakeReplies(page, {
    body: reply("One more line.\n\n".repeat(20) + "The end."),
  });
  await message(page).fill("Tell me everything");
  await message(page).press("Enter");
  await expect(chat(page).getByRole("log")).toContainText("The end.");
  await message(page).focus();
  await setView(page, VISIBLE);
  await isAboveKeyboard(page);
  await expect(
    chat(page).getByRole("log").getByText("The end."),
  ).toBeInViewport({ ratio: 1 });
});

test("sending puts the keyboard away on a phone, so the answer has the room", async ({
  page,
}) => {
  await fakeReplies(page, { body: reply("On MCPs.") });
  await message(page).fill("What is he on?");
  await message(page).press("Enter");
  await expect(message(page)).not.toBeFocused();
  await expect(chat(page).getByRole("log")).toContainText("On MCPs.");
});
