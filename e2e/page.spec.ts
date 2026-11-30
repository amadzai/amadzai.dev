import { expect, test, type Locator, type Page } from "@playwright/test";
import { contrast } from "./contrast";
import { finishEntrances } from "./entrances";

test("shows the name, intro and contact links", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("main").getByRole("heading", { level: 1 }),
  ).toHaveText(/amad\s*zai/i);
  await expect(
    page.getByText("AI engineer and full stack developer from Kuala Lumpur"),
  ).toBeVisible();

  // The hero and the footer each have a Contact button for the dialog, then the profile links.
  for (const nav of ["Contact", "Footer"]) {
    const links = page.getByRole("navigation", { name: nav });
    await expect(links.getByRole("button", { name: "Contact" })).toBeVisible();
    await expect(links.getByRole("link", { name: "GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/amadzai",
    );
    await expect(links.getByRole("link", { name: "LinkedIn" })).toHaveAttribute(
      "href",
      /linkedin\.com\/in\//,
    );
  }
});

test("opens every link in a new tab, except the logo's link home", async ({
  page,
}) => {
  await page.goto("/");
  const targets = await page
    .getByRole("link")
    .evaluateAll((links) =>
      links
        .filter((a) => a.getAttribute("href") !== "/")
        .map((a) => a.getAttribute("target")),
    );
  expect(targets.length).toBeGreaterThan(0);
  expect(new Set(targets)).toEqual(new Set(["_blank"]));
});

test("has no content wider than a 320px screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");
  await finishEntrances(page);

  // The page clips horizontal overflow, so scrollWidth can't reveal it: check each element's box.
  const overflowing = await page.evaluate(() =>
    [...document.querySelectorAll("body *")]
      .filter((el) => !el.closest("[aria-hidden=true]"))
      .filter(
        (el) =>
          el.getBoundingClientRect().right >
          document.documentElement.clientWidth,
      )
      .map((el) => el.outerHTML.slice(0, 80)),
  );
  expect(overflowing).toEqual([]);
});

test("tints each footer link on hover, keeping text contrast", async ({
  page,
}) => {
  await page.goto("/");
  // Contact is a button, styled as a link like the others.
  const links = page
    .getByRole("navigation", { name: "Footer" })
    .locator("a, button");
  const paper = await page.evaluate(
    () => getComputedStyle(document.body).backgroundColor,
  );
  const colour = (link: Locator) =>
    link.evaluate(async (a) => {
      await Promise.all(a.getAnimations().map(({ finished }) => finished));
      return getComputedStyle(a).color;
    });

  const hovered = [];
  for (const link of await links.all()) {
    const before = await colour(link);
    await link.hover();
    const after = await colour(link);
    expect(after).not.toBe(before);
    expect(contrast(after, paper)).toBeGreaterThanOrEqual(4.5);
    hovered.push(after);
  }
  // Each link takes its own colour, as the hero's buttons do.
  expect(new Set(hovered).size).toBe(3);
});

for (const [name, find] of [
  [
    "a pill button",
    (page: Page) =>
      page
        .getByRole("navigation", { name: "Contact" })
        .getByRole("link", { name: "GitHub" }),
  ],
  // Round, but the same press: anything clipping its ::before (overflow-hidden) brings the stutter back.
  [
    "the theme toggle",
    (page: Page) => page.getByRole("button", { name: "Dark mode" }),
  ],
] as const) {
  test(`${name} stays pressed with the cursor on its top or right edge`, async ({
    page,
  }) => {
    // Skip the hero entrance, so the button is already where it rests.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const button = find(page);
    const box = (await button.boundingBox())!;

    for (const [x, y] of [
      [box.x + box.width / 2, box.y + 1],
      [box.x + box.width - 1, box.y + box.height / 2],
    ]) {
      await page.mouse.move(x, y);
      // Long enough for a stutter to show: hover lost, the 0.2s spring back, hover again.
      await page.waitForTimeout(600);
      const [hovered, translate] = await button.evaluate((a) => [
        a.matches(":hover"),
        getComputedStyle(a).translate,
      ]);
      expect(hovered).toBe(true);
      expect(translate).toBe("-3px 3px");
      await page.mouse.move(0, 0);
      await page.waitForTimeout(300);
    }
  });
}
