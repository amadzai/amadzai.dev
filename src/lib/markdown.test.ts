import { describe, expect, test } from "vitest";
import { parse, type Block } from "./markdown";

// The paragraph most cases are about.
const p = (...children: unknown[]) => ({ tag: "p", children });
const strong = (...children: unknown[]) => ({ tag: "strong", children });
const em = (...children: unknown[]) => ({ tag: "em", children });
const code = (text: string) => ({ tag: "code", children: [text] });
const a = (href: string, newTab: boolean, ...children: unknown[]) => ({
  tag: "a",
  href,
  newTab,
  children,
});

const cases = (all: [string, string, unknown[]][]) => {
  for (const [name, text, blocks] of all)
    test(name, () => expect(parse(text)).toEqual(blocks));
};

describe("text", () => {
  cases([
    ["nothing", "", []],
    ["plain text", "He rides.", [p("He rides.")]],
    [
      "paragraphs",
      "One.\n\n\nTwo.\r\n\r\nThree.",
      [p("One."), p("Two."), p("Three.")],
    ],
    ["a line break inside a paragraph", "One.\nTwo.", [p("One.\nTwo.")]],
    [
      "bold, italics and code",
      "**Bold** and *it* and _it_ and `a*b*`.",
      [
        p(
          strong("Bold"),
          " and ",
          em("it"),
          " and ",
          em("it"),
          " and ",
          code("a*b*"),
          ".",
        ),
      ],
    ],
    ["italics inside bold", "**a *b* c**", [p(strong("a ", em("b"), " c"))]],
    ["bold inside italics", "*a **b** c*", [p(em("a ", strong("b"), " c"))]],
    ["bold and italics at once", "***both***", [p(strong(em("both")))]],
    [
      "two bolds on a line",
      "**a** b **c**",
      [p(strong("a"), " b ", strong("c"))],
    ],
  ]);
});

describe("lists", () => {
  cases([
    [
      "bullets, whatever the marker",
      "- One\n* **Two**\n+ Three",
      [{ tag: "ul", items: [["One"], [strong("Two")], ["Three"]] }],
    ],
    [
      "numbers, keeping where they start",
      "3. Three\n4. Four",
      [{ tag: "ol", start: 3, items: [["Three"], ["Four"]] }],
    ],
    [
      "items with blank lines between them",
      "1. One\n\n2. Two",
      [{ tag: "ol", start: 1, items: [["One"], ["Two"]] }],
    ],
    [
      "a list between paragraphs, with a line that carries on an item",
      "He knows:\n- Python,\n  mostly\n- Go\n\nAsk more.",
      [
        p("He knows:"),
        { tag: "ul", items: [["Python,\nmostly"], ["Go"]] },
        p("Ask more."),
      ],
    ],
    [
      "bullets under a number, which goes on counting",
      "1. Work\n   - MCPs\n2. Play",
      [
        { tag: "ol", start: 1, items: [["Work"]] },
        { tag: "ul", items: [["MCPs"]] },
        { tag: "ol", start: 2, items: [["Play"]] },
      ],
    ],
  ]);
});

describe("links", () => {
  cases([
    [
      "elsewhere, in a new tab",
      "[Book **a call**](https://cal.com/amadzai) now",
      [
        p(
          a("https://cal.com/amadzai", true, "Book ", strong("a call")),
          " now",
        ),
      ],
    ],
    [
      "an email address",
      "[Email](mailto:a@example.com)",
      [p(a("mailto:a@example.com", true, "Email"))],
    ],
    [
      "this site's own pages, in this tab",
      "[Projects](https://amadzai.dev/projects)",
      [p(a("https://amadzai.dev/projects", false, "Projects"))],
    ],
    [
      "an address that only looks like this site",
      "[x](https://amadzai.dev.evil.example/) [y](https://amadzai.dev@evil.example/)",
      [
        p(
          a("https://amadzai.dev.evil.example/", true, "x"),
          " ",
          a("https://amadzai.dev@evil.example/", true, "y"),
        ),
      ],
    ],
    [
      "an address with brackets",
      "[Go](https://en.wikipedia.org/wiki/Go_(language)).",
      [p(a("https://en.wikipedia.org/wiki/Go_(language)", true, "Go"), ".")],
    ],
    [
      "inside bold",
      "**[Go](https://go.dev/)**",
      [p(strong(a("https://go.dev/", true, "Go")))],
    ],
  ]);

  for (const address of [
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    "\u0001javascript:alert(1)",
    "java&#115;cript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:x",
    "http://example.com/",
    "//example.com",
    "/projects",
    "https://",
  ])
    test(`${JSON.stringify(address)} stays text`, () =>
      expect(parse(`[x](${address})`)).toEqual([p(`[x](${address})`)]));
});

describe("everything else stays text", () => {
  for (const text of [
    "<script>alert(1)</script> <img src=x onerror=alert(1)>",
    "![cat](https://example.com/cat.png)",
    "## Work",
    "2 * 3 * 4 = 24",
    "snake_case_name and __init",
    "an open ** bold, `tick and [bracket",
    "[no address] (https://example.com)",
  ])
    test(text, () => expect(parse(text)).toEqual([p(text)]));
});

describe("half-written answers", () => {
  for (const [name, text, blocks] of [
    ["bold", "He is **very go", [p("He is ", strong("very go"))]],
    ["bold about to start", "He is **", [p("He is ")]],
    ["bold about to end", "He is **good*", [p("He is ", strong("good"))]],
    ["italics", "He *rid", [p("He ", em("rid"))]],
    ["code", "Run `pnpm d", [p("Run ", code("pnpm d"))]],
    ["a link's text", "See [Book a", [p("See Book a")]],
    [
      "a link's address",
      "See [Book a call](https://cal.c",
      [p("See Book a call")],
    ],
    [
      "a link inside open bold",
      "**[Go](https://go.dev/) an",
      [p(strong(a("https://go.dev/", true, "Go"), " an"))],
    ],
    ["a bullet about to start", "He knows:\n-", [p("He knows:")]],
    [
      "a next number",
      "1. One\n2.",
      [{ tag: "ol", start: 1, items: [["One"]] }],
    ],
    [
      "only the last paragraph",
      "2 **x\n\nHi **y",
      [p("2 **x"), p("Hi ", strong("y"))],
    ],
  ] as [string, string, unknown[]][])
    test(name, () => expect(parse(text, true)).toEqual(blocks));

  const ANSWER =
    "**Now:** he builds *MCPs* and `gateways`.\n\n- [Projects](https://amadzai.dev/projects)\n- **Fast** runs\n\n1. One\n2. [Book a call](https://cal.com/amadzai)";

  // What a visitor would read.
  const words = (blocks: Block[]): string => {
    const read = (node: unknown): string =>
      typeof node === "string"
        ? node
        : Array.isArray(node)
          ? node.map(read).join("")
          : read((node as { children: unknown }).children);
    return blocks
      .map((block) => read("items" in block ? block.items : block.children))
      .join("");
  };

  test("survive a long run of any marker", () => {
    for (const marker of ["[", "*", "**a ", "_a ", "`", "[a](", "- "])
      expect(() => parse(marker.repeat(5000), true), marker).not.toThrow();
  });

  test("are read quickly when a link's address never closes its brackets", () => {
    const text = `[a](${"(ab".repeat(16)} b`;
    const start = performance.now();
    expect(words(parse(text, true))).toBe(text);
    expect(performance.now() - start).toBeLessThan(100);
  });

  test("never flash their markers, wherever the text is cut", () => {
    for (let cut = 1; cut <= ANSWER.length; cut++) {
      const text = ANSWER.slice(0, cut);
      expect(words(parse(text, true)), text).not.toMatch(/[*`[\]()]|https/);
    }
  });
});
