import { expect, test, type Page } from "@playwright/test";
import { contrast } from "./contrast";

const cards = (page: Page) =>
  page.getByRole("region", { name: "projects" }).getByRole("article");

test("shows each Project card in order with its description and stack", async ({
  page,
}) => {
  await page.goto("/");

  await expect(cards(page)).toHaveText([
    /think fast jev\s+A benchmark of decision models against LLMs on crypto market questions\.\s+Python/,
    /lulu\s+A personal chatbot that switches from stuffing to RAG\.\s+Python\s+FastAPI\s+LangChain/,
    /foresight\s+Full-stack work on Foresight, a social-first on-chain prediction market\.\s+TypeScript\s+NestJS\s+Next\.js\s+Solidity/,
    /life, here\s+Backend and AWS infrastructure for Sunway Property's Life, Here campaign site\.\s+Python\s+Django/,
  ]);
});

test("shows each stack's icon before its name, hidden from screen readers", async ({
  page,
}) => {
  await page.goto("/");
  for (const pill of await cards(page).getByRole("listitem").all()) {
    const icon = pill.locator(":scope > svg:first-child");
    await expect(icon).toHaveAttribute("aria-hidden", "true");
    // The icon takes the pill's text colour, so it reads as well as the name.
    expect(await icon.evaluate((svg) => getComputedStyle(svg).fill)).toBe(
      await pill.evaluate((li) => getComputedStyle(li).color),
    );
  }
});

for (const theme of ["light", "dark"]) {
  test(`colours each stack pill with text that reads at 4.5:1 or more, ${theme}`, async ({
    page,
  }) => {
    await page.goto("/");
    await page.evaluate(
      (theme) => (document.documentElement.dataset.theme = theme),
      theme,
    );
    const pills = await cards(page)
      .getByRole("listitem")
      .evaluateAll((all) =>
        all.map((pill) => {
          const { color, backgroundColor } = getComputedStyle(pill);
          return { name: pill.textContent?.trim(), color, backgroundColor };
        }),
      );
    expect(pills).toHaveLength(10);

    for (const { name, color, backgroundColor } of pills) {
      // A transparent pill would have no brand colour.
      expect(backgroundColor, name).not.toBe("rgba(0, 0, 0, 0)");
      // Python's white on yellow is Amad's choice, below the 4.5:1 floor the other pills keep.
      expect(contrast(color, backgroundColor), name).toBeGreaterThanOrEqual(
        name === "Python" ? 2.5 : 4.5,
      );
    }
  });
}

for (const width of [1280, 375]) {
  test(`loads each Cover lazily as AVIF, sized for its box at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");

    for (const card of await cards(page).all()) {
      // The Cover is decorative: the card's heading already names the Project.
      await expect(card.getByRole("img")).toHaveCount(0);
      const cover = card.locator("img");
      await expect(cover).toHaveAttribute("loading", "lazy");
      // Fixed dimensions reserve the space, so nothing shifts as it loads.
      await expect(cover).toHaveAttribute("width", /\d+/);
      await expect(cover).toHaveAttribute("height", /\d+/);

      await cover.scrollIntoViewIfNeeded();
      await expect
        .poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
      const { src, file, shown } = await cover.evaluate(
        async (img: HTMLImageElement) => {
          // naturalWidth of a srcset image reports its sizes slot, so load the chosen file alone to read its width.
          const probe = new Image();
          probe.src = img.currentSrc;
          await probe.decode();
          return {
            src: img.currentSrc,
            file: probe.naturalWidth,
            shown: img.clientWidth * devicePixelRatio,
          };
        },
      );
      expect(src).toMatch(/\.avif$/);
      // At least as wide as it is drawn, so it stays sharp, but not the full-size source.
      expect(file).toBeGreaterThanOrEqual(shown);
      expect(file).toBeLessThanOrEqual(shown * 2);
    }
  });
}

test("opens a Project's source, or its site when the code is private, from a click anywhere on its card above the links", async ({
  page,
}) => {
  await page.goto("/");
  // What a click at the middle of this element would land on.
  const target = (part: string, card: number) =>
    cards(page)
      .nth(card)
      .locator(part)
      .first()
      .evaluate((element) => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(
          box.x + box.width / 2,
          box.y + box.height / 2,
        );
        return hit?.closest("a")?.getAttribute("href");
      });

  for (const [card, source] of [
    [0, "https://github.com/amadzai/think-fast-jev"],
    [1, "https://github.com/amadzai/lulu"],
    [2, "https://foresight.now/"],
    [3, "https://lifehere.sunwayproperty.com/"],
  ] as const) {
    await cards(page).nth(card).scrollIntoViewIfNeeded();
    for (const part of ["img", "h3", "p", "ul"]) {
      expect(await target(part, card), part).toBe(source);
    }
  }
});

test("shows the cards in two columns, stacked in one on phones", async ({
  page,
}) => {
  const boxes = () =>
    cards(page).evaluateAll((all) =>
      all.map((card) => card.getBoundingClientRect().left),
    );
  await page.goto("/");
  const [first, second, third, fourth] = await boxes();
  expect(second).toBeGreaterThan(first);
  expect([third, fourth]).toEqual([first, second]);

  await page.setViewportSize({ width: 375, height: 800 });
  expect(new Set(await boxes()).size).toBe(1);
});

test("links each Project to its source when public, and to its live site when it has one", async ({
  page,
}) => {
  await page.goto("/");
  const links = (card: number) =>
    cards(page)
      .nth(card)
      .getByRole("link")
      .evaluateAll((all) =>
        all.map((a) => [a.textContent?.trim(), a.getAttribute("href")]),
      );

  expect(await links(0)).toEqual([
    ["GitHub", "https://github.com/amadzai/think-fast-jev"],
  ]);
  expect(await links(1)).toEqual([
    ["GitHub", "https://github.com/amadzai/lulu"],
  ]);
  // Private code: the card links to its site only.
  expect(await links(2)).toEqual([["Live site", "https://foresight.now/"]]);
  expect(await links(3)).toEqual([
    ["Live site", "https://lifehere.sunwayproperty.com/"],
  ]);
});

test("gives each featured Project's Cover a corner of its own colour", async ({
  page,
}) => {
  await page.goto("/");
  const corners = await cards(page)
    .locator(".cover")
    .evaluateAll((all) =>
      all.map((cover) => getComputedStyle(cover, "::after").backgroundColor),
    );
  expect(new Set(corners).size).toBe(4);
});

test("wakes a card's cover when one of its links has keyboard focus, as on hover", async ({
  page,
}) => {
  await page.goto("/");
  const card = cards(page).first();
  const cover = card.locator("img");
  await expect(cover).toHaveCSS("scale", "none");

  await card.getByRole("link", { name: "GitHub" }).focus();

  await expect(cover).toHaveCSS("scale", "1.04");
});

test("shows the first four Projects at home, with a link to all of them", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { level: 2, name: "featured projects" }),
  ).toBeVisible();
  await expect(cards(page)).toHaveCount(4);
  const all = page
    .getByRole("region", { name: "projects" })
    .getByRole("link", { name: "All projects" });
  await expect(all).toHaveAttribute("href", "/projects");

  await all.click();
  await expect(page).toHaveURL(/\/projects\/?$/);
});

test("lists every Project on the Projects page, under the page's own heading", async ({
  page,
}) => {
  await page.goto("/projects");
  await expect(page).toHaveTitle("Projects | Amad Zai");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("projects");
  await expect(cards(page).getByRole("heading", { level: 2 })).toHaveText([
    "think fast jev",
    "lulu",
    "foresight",
    "life, here",
    "gambit",
    "bytesize",
    "swap price resolver",
    "amadzai.dev",
  ]);
  // Already on the full list: no link to it.
  await expect(page.getByRole("link", { name: "All projects" })).toHaveCount(0);
});

const projectsPlayStates = (page: Page) =>
  page
    .getByRole("region", { name: "projects" })
    .evaluate((el) =>
      el.getAnimations({ subtree: true }).map((a) => a.playState),
    );

test("the Projects page's entrance waits until the tab is visible", async ({
  page,
}) => {
  // Make the page report itself hidden until the test says otherwise.
  await page.addInitScript(() => {
    let hidden = true;
    Object.defineProperty(document, "hidden", { get: () => hidden });
    Object.defineProperty(document, "visibilityState", {
      get: () => (hidden ? "hidden" : "visible"),
    });
    Object.assign(window, {
      showPage: () => {
        hidden = false;
        document.dispatchEvent(new Event("visibilitychange"));
      },
    });
  });
  await page.goto("/projects");

  const hidden = await projectsPlayStates(page);
  expect(hidden.length).toBeGreaterThan(0);
  expect(new Set(hidden)).toEqual(new Set(["paused"]));

  await page.evaluate(() =>
    (window as unknown as { showPage(): void }).showPage(),
  );
  expect(await projectsPlayStates(page)).not.toContain("paused");
});

test("keeps the home page's Projects section still: the hero has the entrance", async ({
  page,
}) => {
  await page.goto("/");
  expect(await projectsPlayStates(page)).toEqual([]);
});

test("stretches All projects across the column on phones, and keeps it at the right on desktops", async ({
  page,
}) => {
  const widths = () =>
    page.evaluate(() => {
      const box = (el: Element | null) => el!.getBoundingClientRect();
      const link = box(document.querySelector('a[href="/projects"].press'));
      const card = box(document.querySelector("article"));
      const grid = box(document.querySelector("article")!.parentElement);
      return {
        link: link.width,
        card: card.width,
        right: link.right,
        gridRight: grid.right,
      };
    });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/");
  const phone = await widths();
  expect(phone.link).toBeCloseTo(phone.card, 0);

  await page.setViewportSize({ width: 1440, height: 900 });
  const desktop = await widths();
  expect(desktop.link).toBeLessThan(desktop.card / 2);
  expect(desktop.right).toBeCloseTo(desktop.gridRight, 0);
});
