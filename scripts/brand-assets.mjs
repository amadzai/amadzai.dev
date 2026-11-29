// Draws the favicon fallbacks, the Apple touch icon and the share image from the mark, into public/.
// Run against the built site, so the share image uses the real fonts and hero art:
//   pnpm build && pnpm preview --port 4322   (in one terminal)
//   pnpm brand-assets                        (in another)
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const SITE = "http://localhost:4322";
const mark = await readFile(
  new URL("../src/assets/mark.svg", import.meta.url),
  "utf8",
);
const out = (name) => new URL(`../public/${name}`, import.meta.url);

const browser = await chromium.launch();

// A drawing alone at an exact pixel size, on a transparent background.
async function png(svg, size) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
  });
  await page.setContent(
    `<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  const data = await page.screenshot({ omitBackground: true });
  await page.close();
  return data;
}

// An ICO file that holds PNGs: a 6-byte header, a 16-byte entry per image, then the images.
function ico(pngs) {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size, entry);
    header.writeUInt8(size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map(({ data }) => data)]);
}

const sizes = [16, 32, 48];

try {
  // The favicon files take the site's rounded favicon; the Apple touch icon keeps the square mark, as iOS rounds it.
  const favicon = await fetch(`${SITE}/favicon.svg`)
    .then((response) => response.text())
    .catch(() => {
      throw new Error(
        `No site at ${SITE}. Start it first: pnpm build && pnpm preview --port 4322`,
      );
    });
  const icons = await Promise.all(
    sizes.map(async (size) => ({ size, data: await png(favicon, size) })),
  );
  await writeFile(out("favicon.ico"), ico(icons));
  await writeFile(out("icon-192.png"), await png(favicon, 192));
  await writeFile(out("apple-touch-icon.png"), await png(mark, 180));

  // The share image: the logo and name over the hero art, on the page's own paper and fonts.
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(SITE).catch(() => {
    throw new Error(
      `No site at ${SITE}. Start it first: pnpm build && pnpm preview --port 4322`,
    );
  });
  await page.evaluate((mark) => {
    const [first, last] = document.querySelectorAll("#hero-name .name");
    const art = document.querySelector("section svg");
    if (!first || !last || !art) {
      throw new Error(
        "The hero's name or art has moved; update the selectors.",
      );
    }
    // No intro line: the preview card prints the description under the image.
    // Inline styles, so the share image adds no classes to the site's stylesheet.
    document.body.innerHTML = `
      <div style="position:relative;height:630px;padding:72px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center">
        <div style="width:104px;height:104px">${mark}</div>
        <h1 style="margin-top:28px;font-size:156px;line-height:.85;font-weight:800;letter-spacing:-.03em;text-transform:lowercase">
          <span style="display:block"></span><span style="display:block;color:var(--color-red)"></span>
        </h1>
        <div style="position:absolute;right:64px;bottom:64px;width:600px">${art.outerHTML}</div>
      </div>`;
    const [a, b] = document.querySelectorAll("h1 span");
    a.textContent = first.textContent;
    b.textContent = last.textContent;
    document.body.style.padding = "0";
  }, mark);
  await page.evaluate(() => document.fonts.ready);
  await writeFile(out("og.png"), await page.screenshot());
} finally {
  await browser.close();
}
