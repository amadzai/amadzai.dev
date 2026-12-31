import { expect, test, type Page } from "@playwright/test";

const lulu = (page: Page) => page.locator("#chat-button");

// How far each pupil is from the middle of its eye, left eye first.
const gaze = (page: Page) =>
  lulu(page)
    .locator("[data-pupil]")
    .evaluateAll((all) =>
      all.map((pupil) => {
        const middle = (el: Element) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return { x: x + width / 2, y: y + height / 2 };
        };
        const [seen, eye] = [
          middle(pupil),
          middle(pupil.parentElement!.previousElementSibling!),
        ];
        return { x: seen.x - eye.x, y: seen.y - eye.y };
      }),
    );

const middle = async (page: Page) => {
  const { x, y, width, height } = (await lulu(page).boundingBox())!;
  return { x: x + width / 2, y: y + height / 2 };
};

test("Lulu's eyes follow the cursor, together", async ({ page }) => {
  await page.goto("/");
  const { x, y } = await middle(page);
  for (const [dx, dy] of [
    [-400, 0],
    [0, -400],
    [-300, -300],
  ]) {
    await page.mouse.move(x + dx, y + dy);
    await expect
      .poll(async () =>
        (await gaze(page)).every(
          (at) =>
            (dx ? at.x < -1 : Math.abs(at.x) < 1) &&
            (dy ? at.y < -1 : Math.abs(at.y) < 1),
        ),
      )
      .toBe(true);
  }
});

test("on hover, or with keyboard focus, Lulu looks straight at the visitor", async ({
  page,
}) => {
  await page.goto("/");
  const isStraight = async () =>
    (await gaze(page)).every(
      (at) => Math.abs(at.x) < 0.7 && Math.abs(at.y) < 0.7,
    );
  const { x, y } = await middle(page);
  await page.mouse.move(x - 400, y);
  await expect.poll(isStraight).toBe(false);
  // Anywhere on her, not only the middle.
  await page.mouse.move(x - 35, y);
  await expect.poll(isStraight).toBe(true);

  await page.mouse.move(x - 400, y);
  await expect.poll(isStraight).toBe(false);
  await page.keyboard.press("Tab");
  await lulu(page).focus();
  await expect.poll(isStraight).toBe(true);
});

test("with reduced motion, Lulu keeps the look she is drawn with", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const drawn = await gaze(page);
  expect(drawn).toHaveLength(2);
  const { x, y } = await middle(page);
  await page.mouse.move(x - 400, y);
  await page.mouse.move(x, y);
  await page.waitForTimeout(300);
  expect(await gaze(page)).toEqual(drawn);
});
