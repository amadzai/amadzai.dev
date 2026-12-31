import { devices, expect, test } from "@playwright/test";

const paper = () => getComputedStyle(document.body).backgroundColor;

test("is always light, whatever the system prefers or an earlier visit saved", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  // Night mode is off, but its toggle used to save this.
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.goto("/");
  await expect(page.locator("#chat-button")).toBeVisible();
  expect(await page.evaluate(paper)).toBe("rgb(236, 227, 209)");
  await expect(page.getByRole("button", { name: "Dark mode" })).toHaveCount(0);
});

test.describe("on a touch screen", () => {
  const { defaultBrowserType, ...phone } = devices["Pixel 7"];
  test.use(phone);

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
