// Turns an answer from lulu into page elements. A model wrote it, so it is never trusted: only the few kinds of
// markdown below become elements, made one by one, and everything else, HTML included, stays text.

export type Inline =
  | string
  | { tag: "strong" | "em" | "code"; children: Inline[] }
  | { tag: "a"; href: string; newTab: boolean; children: Inline[] };

export type Block =
  | { tag: "p"; children: Inline[] }
  | { tag: "ul" | "ol"; start?: number; items: Inline[][] };

const SITE_HOST = "amadzai.dev";
const LINK_PROTOCOLS = ["https:", "mailto:"];

// Bold in italics in a link is as deep as real answers go. A long run of markers must not exhaust the call stack.
const MAX_DEPTH = 8;

const LIST_ITEM = /^\s*(?:[-*+]|(\d{1,9})[.)])\s+(\S.*)$/;
// A list marker with nothing after it yet.
const BARE_MARKER = /^\s*(?:[-*+]|\d{1,9}[.)])\s*$/;

// Each is tried right at a marker. Text inside * or _ can't start or end with a space.
const CLOSED = [
  { tag: "code", pattern: /`([^`]+)`/y },
  { tag: "strong", pattern: /\*\*(\S|\S[^]*?\S)\*\*(?!\*)/y },
  { tag: "em", pattern: /\*([^\s*]|[^\s*][^]*?[^\s*])\*(?!\*)/y },
  { tag: "em", pattern: /_([^\s_]|[^\s_][^]*?[^\s_])_(?![\p{L}\p{N}_])/uy },
] as const;
const OPEN = [
  { tag: "code", pattern: /`/y },
  { tag: "strong", pattern: /\*\*(?!\s)/y },
  { tag: "em", pattern: /[*_](?!\s)/y },
] as const;
// The address may hold one level of brackets.
const LINK = /\[([^\][]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/y;
const OPEN_LINK = /\[([^\][]*)(?:\](?:\((?:[^()\s]|\([^()\s]*\)?)*)?)?$/y;

const matchAt = (pattern: RegExp, text: string, index: number) => {
  pattern.lastIndex = index;
  return pattern.exec(text);
};

const link = (address: string, children: Inline[]): Inline | undefined => {
  if (!URL.canParse(address)) return undefined;
  const { protocol, hostname, href } = new URL(address);
  if (!LINK_PROTOCOLS.includes(protocol)) return undefined;
  return { tag: "a", href, newTab: hostname !== SITE_HOST, children };
};

// `isPartial`: more of this text is still to come, so a marker without its partner counts as open to the end.
const parseInline = (text: string, isPartial: boolean, depth = 0): Inline[] => {
  if (depth > MAX_DEPTH) return [text];
  const nodes: Inline[] = [];
  const add = (node: Inline) => {
    const last = nodes.at(-1);
    if (typeof node === "string" && typeof last === "string")
      nodes[nodes.length - 1] = last + node;
    else if (node !== "") nodes.push(node);
  };
  const children = (tag: string, inner: string, isOpen: boolean) =>
    tag === "code" ? [inner] : parseInline(inner, isOpen, depth + 1);

  let index = 0;
  scan: while (index < text.length) {
    const next = text.slice(index).search(/[`*_[]/);
    if (next === -1) break;
    add(text.slice(index, index + next));
    index += next;
    const marker = text[index];
    const before = text[index - 1] ?? "";

    if (marker === "[" && before !== "!") {
      const closed = matchAt(LINK, text, index);
      if (closed) {
        const [source, label, address] = closed;
        add(link(address, parseInline(label, false, depth + 1)) ?? source);
        index += source.length;
        continue;
      }
      const open = isPartial && matchAt(OPEN_LINK, text, index);
      if (open) {
        parseInline(open[1], true, depth + 1).forEach(add);
        return nodes;
      }
    } else if (
      marker !== "[" &&
      !(marker === "_" && /[\p{L}\p{N}_]/u.test(before))
    ) {
      for (const { tag, pattern } of CLOSED) {
        const closed = matchAt(pattern, text, index);
        if (!closed) continue;
        add({ tag, children: children(tag, closed[1], false) });
        index += closed[0].length;
        continue scan;
      }
      for (const { tag, pattern } of isPartial ? OPEN : []) {
        const open = matchAt(pattern, text, index);
        if (!open) continue;
        const inner = children(tag, text.slice(index + open[0].length), true);
        if (inner.some((node) => node !== "")) add({ tag, children: inner });
        return nodes;
      }
    }
    add(marker);
    index += 1;
  }
  add(text.slice(index));
  return nodes;
};

// `isPartial`: the answer is still being written. Its last markers are then hidden instead of shown until they close.
export function parse(answer: string, isPartial = false): Block[] {
  // Text stays raw until every line is placed, as bold or a link may run over a line break.
  const blocks: { tag: "p" | "ul" | "ol"; start?: number; texts: string[] }[] =
    [];
  const lines = answer.split(/\r?\n/);
  if (isPartial && BARE_MARKER.test(lines.at(-1)!)) lines.pop();
  let isAfterGap = true;
  for (const line of lines) {
    if (!line.trim()) {
      isAfterGap = true;
      continue;
    }
    const last = blocks.at(-1);
    const item = LIST_ITEM.exec(line);
    if (item) {
      const [, number, text] = item;
      const tag = number ? "ol" : "ul";
      if (last?.tag === tag) last.texts.push(text);
      else
        blocks.push({
          tag,
          ...(number && { start: Number(number) }),
          texts: [text],
        });
    } else if (last && !isAfterGap) {
      last.texts.push(`${last.texts.pop()}\n${line.trim()}`);
    } else {
      blocks.push({ tag: "p", texts: [line.trimStart()] });
    }
    isAfterGap = false;
  }
  return blocks.map(({ tag, start, texts }, i) => {
    const items = texts.map((text, j) =>
      parseInline(
        text,
        isPartial && i === blocks.length - 1 && j === texts.length - 1,
      ),
    );
    if (tag === "p") return { tag, children: items[0] };
    return { tag, ...(start !== undefined && { start }), items };
  });
}

const inlineNode = (node: Inline): Node => {
  if (typeof node === "string") return document.createTextNode(node);
  const element = document.createElement(node.tag);
  if (node.tag === "a") {
    element.setAttribute("href", node.href);
    if (node.newTab) element.setAttribute("target", "_blank");
  }
  element.append(...node.children.map(inlineNode));
  return element;
};

const blockNode = (block: Block): Element => {
  const element = document.createElement(block.tag);
  if (block.tag === "p") {
    element.append(...block.children.map(inlineNode));
    return element;
  }
  if (block.start !== undefined)
    element.setAttribute("start", String(block.start));
  element.append(
    ...block.items.map((item) => {
      const li = document.createElement("li");
      li.append(...item.map(inlineNode));
      return li;
    }),
  );
  return element;
};

// Shows the answer so far. Blocks that didn't change stay as they are, so a link in one keeps its focus.
export function render(
  answer: string,
  container: Element,
  isPartial: boolean,
): void {
  const blocks = parse(answer, isPartial).map(blockNode);
  const shown = [...container.children];
  blocks.forEach((block, i) => {
    if (!shown[i]) container.append(block);
    else if (!shown[i].isEqualNode(block)) shown[i].replaceWith(block);
  });
  shown.slice(blocks.length).forEach((block) => block.remove());
}
