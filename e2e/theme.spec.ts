import { devices, expect, test } from "@playwright/test";

const paper = () => getComputedStyle(document.body).backgroundColor;

test("opens in light mode, even when the system prefers dark", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");

  await expect(page.getByRole("button", { name: "Dark mode" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(await page.evaluate(paper)).toBe("rgb(236, 227, 209)");
});

test("switches to dark mode and back, and remembers the choice on reload", async ({
  page,
}) => {
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Dark mode" });

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(paper)).toBe("rgb(33, 27, 22)");

  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(paper)).toBe("rgb(33, 27, 22)");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await page.reload();
  expect(await page.evaluate(paper)).toBe("rgb(236, 227, 209)");
});

for (const width of [320, 768, 1024, 1440]) {
  test(`keeps the toggle clear of the footer at the page's end at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

    const toggle = await page
      .getByRole("button", { name: "Dark mode" })
      .boundingBox();
    const footer = await page.locator("footer").boundingBox();
    expect(toggle!.y).toBeGreaterThan(footer!.y + footer!.height);
  });
}

test.describe("on a touch screen", () => {
  const { defaultBrowserType, ...phone } = devices["Pixel 7"];
  test.use(phone);

  test("springs the toggle back up after a tap, instead of staying pressed", async ({
    page,
  }) => {
    await page.goto("/");
    const toggle = page.getByRole("button", { name: "Dark mode" });

    await toggle.tap();

    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(toggle).toHaveCSS("translate", "none");
  });

  test("springs the Copy email tile back up after a tap", async ({ page }) => {
    await page.goto("/");
    await page
      .getByRole("navigation", { name: "Contact" })
      .getByRole("button", { name: "Contact" })
      .tap();
    const tile = page.getByRole("button", { name: /Copy email/ });

    await tile.tap();

    await expect(tile).toHaveCSS("translate", "none");
  });
});
