import { expect, test, type Page } from "@playwright/test";
import { contrast } from "./contrast";
import { event, fakeReplies, fakeSettings, reply, streamReplies } from "./lulu";

const log = (page: Page) => page.getByRole("log");

const ask = async (page: Page) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Chat with Lulu" }).click();
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Tell me about Amad");
  await message.press("Enter");
};

test.beforeEach(({ page }) => fakeSettings(page));

test("shows paragraphs, bold, italics, code, lists and links in an answer", async ({
  page,
}) => {
  await fakeReplies(page, {
    body: reply(
      "He builds **MCPs** and *gateways* with `FastAPI`.\n\nHe also:\n- rides\n- reads\n\n1. [Projects](https://amadzai.dev/projects)\n2. [Book a call](https://cal.com/amadzai)",
    ),
  });
  await ask(page);

  await expect(log(page).getByRole("strong")).toHaveText("MCPs");
  await expect(log(page).getByRole("strong")).toHaveCSS("font-weight", "800");
  await expect(log(page).getByRole("emphasis")).toHaveCSS(
    "font-style",
    "italic",
  );
  await expect(log(page).getByRole("code")).toHaveText("FastAPI");
  await expect(log(page).getByRole("listitem")).toHaveText([
    "rides",
    "reads",
    "Projects",
    "Book a call",
  ]);
  await expect(log(page).getByRole("list").first()).toHaveCSS(
    "list-style-type",
    "square",
  );
  await expect(log(page).getByRole("list").last()).toHaveCSS(
    "list-style-type",
    "decimal",
  );

  // This site's own pages stay in the tab, so only the other opens a new one.
  const own = log(page).getByRole("link", { name: "Projects" });
  await expect(own).toHaveAttribute("href", "https://amadzai.dev/projects");
  await expect(own).not.toHaveAttribute("target");
  await expect(
    log(page).getByRole("link", { name: "Book a call" }),
  ).toHaveAttribute("target", "_blank");

  // Read out as words, not run together.
  await expect(page.getByRole("status")).toHaveText(/rides\s+reads\s+Projects/);
});

for (const theme of ["light", "dark"])
  test(`links and code in an answer read at 4.5:1 or more, ${theme}`, async ({
    page,
  }) => {
    await page.addInitScript(
      (theme) => localStorage.setItem("theme", theme),
      theme,
    );
    await fakeReplies(page, {
      body: reply("[Book a call](https://cal.com/amadzai) with `code`"),
    });
    await ask(page);
    const link = log(page).getByRole("link");
    await expect(link).toHaveCSS("text-decoration-line", "underline");
    const paper = await page
      .getByRole("dialog", { name: "Chat with Lulu" })
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    const colour = (el: Element) => getComputedStyle(el).color;
    expect(contrast(await link.evaluate(colour), paper)).toBeGreaterThanOrEqual(
      4.5,
    );
    const code = await log(page)
      .getByRole("code")
      .evaluate((el) => {
        const { color, backgroundColor } = getComputedStyle(el);
        return { color, backgroundColor };
      });
    expect(contrast(code.color, code.backgroundColor)).toBeGreaterThanOrEqual(
      4.5,
    );
  });

test("formats an answer while it is written, without its markers, and leaves finished parts alone", async ({
  page,
}) => {
  const write = await streamReplies(page);
  await ask(page);
  await write(
    event("text", {
      text: "See [Projects](https://amadzai.dev/projects).\n\nHe is **ver",
    }),
  );
  await expect(log(page).getByRole("strong")).toHaveText("ver");
  await expect(log(page)).not.toContainText("*");

  // A visitor who has reached the link keeps it while the rest arrives.
  const link = log(page).getByRole("link", { name: "Projects" });
  await link.focus();
  await write(
    event("text", { text: "y** busy, 2 ** 3" }) +
      event("done", { kind: "answered" }),
  );
  await expect(log(page)).toContainText("He is very busy, 2 ** 3");
  await expect(link).toBeFocused();
});

test("never runs anything hidden in a reply", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { ran: false });
    document.addEventListener("securitypolicyviolation", () =>
      // The policy would stop it too, but it should never get that far.
      Object.assign(window, { ran: true }),
    );
  });
  const hidden =
    '<script>window.ran = true</script> <img src="x" onerror="window.ran = true"> [click me](javascript:window.ran=true) [me](data:text/html,x)';
  await fakeReplies(page, { body: reply(hidden) });
  await ask(page);

  // All of it shows as the text it is.
  await expect(log(page)).toContainText(hidden);
  await expect(log(page).locator("script, img, a")).toHaveCount(0);
  await log(page).getByText("click me").click();
  expect(
    await page.evaluate(() => (window as unknown as { ran: boolean }).ran),
  ).toBe(false);
});

test("wraps long words and links inside the panel at 320px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const long = "a".repeat(90);
  await fakeReplies(page, {
    body: reply(
      `${long} **${long}** \`${long}\`\n\n- [https://example.com/${long}](https://example.com/${long})\n\n1000. ${long}`,
    ),
  });
  await ask(page);
  await expect(log(page).getByRole("link")).toBeVisible();
  const overflow = await page.evaluate(() =>
    // The status is for screen readers only and never seen.
    [
      document.documentElement,
      ...document.querySelectorAll("#chat, #chat :not([role=status])"),
    ]
      .filter((el) => el.scrollWidth > el.clientWidth && el.clientWidth > 0)
      .map((el) => el.outerHTML.slice(0, 80)),
  );
  expect(overflow).toEqual([]);
});
