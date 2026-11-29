/**
 * Paste cleaning: "keep the meaning, drop the print styling" (the approach of TipTap, Quill,
 * CKEditor "Paste from Office" and TinyMCE's default paste).
 *
 * Clipboard HTML from Word, Google Docs, Excel or web pages carries document/print styling
 * (Calibri 11pt, pt/inch margins, forced black text, Mso classes, <o:p>, fake list bullets,
 * file:/// images). Kept as-is it breaks the editor: invisible text in dark mode, mixed fonts,
 * lists the toolbar can't edit, tables wider than a phone, broken images.
 *
 * The cleaner parses the HTML in an inert document (no scripts run, no images load) and rebuilds
 * it from an allowlist, so pasted content looks exactly like content typed in the editor:
 *   kept:    headings, paragraphs, lists (Word's fake bullets become real nested lists), tables,
 *            links, line breaks, blockquotes, code; bold/italic/underline/strike/sup/sub (also when
 *            expressed as CSS, e.g. Google Docs' font-weight:700); colors the author chose;
 *            alignment; http(s)/data images.
 *   dropped: fonts, sizes, line-height, margins, default black/white/grey text colors, classes,
 *            ids, Office tags, scripts, event handlers, unsafe URLs, local-file images.
 */
import { IMAGE_CONTAINER_CLASS, customTable, listItemStyle, listStyle, tableCell, tableHeaderCell } from "./constant";
import { sanitizeUrl } from "./sanitize";
import { TABLE_WRAPPER_CLASS } from "./table";

export type PasteMode = "clean" | "keep" | "plain";

interface Formats {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  script?: "sup" | "sub" | "";
  code?: boolean;
  /** "" means "explicitly reset to the editor default". */
  color?: string;
  background?: string;
  font?: string;
  size?: string;
  href?: string;
}

type Run = { kind: "text"; text: string; f: Formats } | { kind: "br"; f: Formats } | { kind: "image"; node: HTMLElement };

interface Ctx {
  doc: Document;
  mode: "clean" | "keep";
  depth: number;
  stats: PasteStats;
}

export interface PasteStats {
  /** Images that were dropped because their source can't work for readers (file:, cid:, blob:, ...). */
  droppedImages: number;
}

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "caption", "dd", "details", "div", "dl", "dt", "fieldset",
  "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "li",
  "main", "nav", "ol", "p", "pre", "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead", "tr", "ul",
]);
const BLOCK_SELECTOR = Array.from(BLOCK_TAGS).join(",");
const DROP_TAGS = new Set([
  "script", "style", "meta", "link", "title", "head", "iframe", "frame", "frameset", "object", "embed", "noscript",
  "template", "svg", "math", "canvas", "audio", "video", "source", "track", "input", "button", "select", "option",
  "textarea", "map", "area", "applet", "base", "col", "colgroup", "xml", "datalist", "output", "progress", "meter",
]);
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
const ALIGNMENTS = new Set(["center", "right", "justify"]);

// ---------------------------------------------------------------------------------------------
// Style parsing (own parser: deterministic across browsers/jsdom and keeps Office's raw values)
// ---------------------------------------------------------------------------------------------

const parseStyle = (raw: string | null): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const declaration of raw.split(";")) {
    const i = declaration.indexOf(":");
    if (i < 0) continue;
    const key = declaration.slice(0, i).trim().toLowerCase();
    const value = declaration.slice(i + 1).trim().replace(/\s*!important$/i, "");
    if (key && value) out[key] = value;
  }
  return out;
};

const NEUTRAL_COLOR_NAMES = new Set([
  "black", "white", "gray", "grey", "silver", "gainsboro", "dimgray", "dimgrey", "darkgray", "darkgrey", "lightgray",
  "lightgrey", "whitesmoke", "snow", "ivory", "windowtext", "window", "canvas", "canvastext", "auto", "inherit",
  "initial", "unset", "currentcolor", "transparent", "none",
]);

const COLOR_TOKEN = /^(#[0-9a-f]{3,8}|rgba?\([^()]*\)|hsla?\([^()]*\)|[a-z]+)$/i;

const channel = (v: string) => (v.endsWith("%") ? (parseFloat(v) * 255) / 100 : parseFloat(v));

/**
 * Black, white, greys and fully transparent colors are "no color": they are document defaults,
 * not something the author chose, and they make text invisible in the other theme.
 */
export const isNeutralColor = (value: string): boolean => {
  const v = value.trim().toLowerCase();
  if (NEUTRAL_COLOR_NAMES.has(v)) return true;

  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? hex.split("").map((c) => c + c).join("") : hex;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
    const a = full.length === 8 ? parseInt(full.slice(6, 8), 16) : 255;
    return a === 0 || Math.max(r, g, b) - Math.min(r, g, b) <= 24;
  }

  const rgb = /^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (rgb) {
    const [r, g, b] = [rgb[1], rgb[2], rgb[3]].map(channel);
    const a = rgb[4] === undefined ? 1 : rgb[4].endsWith("%") ? parseFloat(rgb[4]) / 100 : parseFloat(rgb[4]);
    return a === 0 || Math.max(r, g, b) - Math.min(r, g, b) <= 24;
  }

  const hsl = /^hsla?\(\s*[\d.]+(?:deg)?[\s,]+([\d.]+)%[\s,]+[\d.]+%(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (hsl) return parseFloat(hsl[1]) <= 8 || hsl[2] === "0" || hsl[2] === "0%";

  return false;
};

/** "" = reset to default (neutral), undefined = not a usable color. */
const readColor = (value: string | undefined): string | undefined => {
  if (!value) return undefined;
  const v = value.trim();
  if (!COLOR_TOKEN.test(v)) return undefined;
  return isNeutralColor(v) ? "" : v;
};

/** Color inside a `background` shorthand (e.g. Word's `background:yellow`). */
const readBackground = (styles: Record<string, string>): string | undefined => {
  if (styles["background-color"]) return readColor(styles["background-color"]);
  const shorthand = styles.background;
  if (!shorthand) return undefined;
  if (COLOR_TOKEN.test(shorthand.trim())) return readColor(shorthand);
  const token = /#[0-9a-f]{3,8}\b|rgba?\([^()]*\)|hsla?\([^()]*\)/i.exec(shorthand)?.[0];
  return readColor(token);
};

const LEGACY_FONT_SIZES: Record<string, string> = { "1": "10px", "2": "13px", "3": "16px", "4": "18px", "5": "24px", "6": "32px", "7": "48px" };

const elementFormats = (el: Element, styles: Record<string, string>, ctx: Ctx): Formats => {
  const tag = el.localName;
  const f: Formats = {};

  if (tag === "b" || tag === "strong") f.bold = true;
  if (tag === "i" || tag === "em" || tag === "cite" || tag === "dfn" || tag === "var") f.italic = true;
  if (tag === "u" || tag === "ins") f.underline = true;
  if (tag === "s" || tag === "strike" || tag === "del") f.strike = true;
  if (tag === "sup" || tag === "sub") f.script = tag;
  if (tag === "code" || tag === "kbd" || tag === "samp" || tag === "tt") f.code = true;
  if (tag === "mark") f.background = "yellow";
  if (tag === "font") {
    const color = readColor(el.getAttribute("color") ?? undefined);
    if (color !== undefined) f.color = color;
    if (ctx.mode === "keep") {
      const face = el.getAttribute("face");
      const size = LEGACY_FONT_SIZES[el.getAttribute("size") ?? ""];
      if (face) f.font = face;
      if (size) f.size = size;
    }
  }

  const weight = styles["font-weight"]?.toLowerCase();
  if (weight) {
    const n = Number(weight);
    if (weight === "bold" || weight === "bolder" || n >= 600) f.bold = true;
    else if (weight === "normal" || weight === "lighter" || (n > 0 && n < 600)) f.bold = false; // e.g. Docs' <b style="font-weight:normal">
  }
  const style = styles["font-style"]?.toLowerCase();
  if (style === "italic" || style === "oblique") f.italic = true;
  else if (style === "normal") f.italic = false;

  const decoration = (styles["text-decoration-line"] ?? styles["text-decoration"] ?? "").toLowerCase();
  if (decoration.includes("underline")) f.underline = true;
  if (decoration.includes("line-through")) f.strike = true;

  const align = styles["vertical-align"]?.toLowerCase();
  if (align === "super" || align === "sub") f.script = align === "super" ? "sup" : "sub";

  const color = readColor(styles.color);
  if (color !== undefined) f.color = color;
  const background = readBackground(styles);
  if (background !== undefined) f.background = background;

  if (ctx.mode === "keep") {
    if (styles["font-family"]) f.font = styles["font-family"];
    if (styles["font-size"]) f.size = styles["font-size"];
  }
  return f;
};

const merge = (parent: Formats, child: Formats): Formats => {
  const next: Formats = { ...parent };
  (Object.keys(child) as (keyof Formats)[]).forEach((key) => {
    if (child[key] !== undefined) (next as Record<string, unknown>)[key] = child[key];
  });
  return next;
};

const blockAlignment = (el: Element, styles: Record<string, string>): string | null => {
  const value = (styles["text-align"] ?? el.getAttribute("align") ?? "").toLowerCase();
  return ALIGNMENTS.has(value) ? value : null;
};

const isDropped = (el: Element) => DROP_TAGS.has(el.localName) || el.localName.includes(":") || el.classList.contains("Apple-interchange-newline");

const hasBlockDescendant = (el: Element) => !!el.querySelector(BLOCK_SELECTOR);

// ---------------------------------------------------------------------------------------------
// Word: "fake" list paragraphs (mso-list) -> real nested <ul>/<ol>
// ---------------------------------------------------------------------------------------------

const MSO_LIST = /mso-list:\s*l\d+\s+level(\d+)/i;
const ORDERED_MARKER = /^\(?([0-9]+|[a-z]|[ivxlcdm]+)[.)]$/i;

const convertWordLists = (root: HTMLElement, doc: Document) => {
  const items = Array.from(root.querySelectorAll<HTMLElement>("p, div, h1, h2, h3, h4, h5, h6")).filter((el) =>
    MSO_LIST.test(el.getAttribute("style") ?? "")
  );
  const groups: HTMLElement[][] = [];
  items.forEach((item) => {
    const group = groups[groups.length - 1];
    if (group && group[group.length - 1].nextElementSibling === item) group.push(item);
    else groups.push([item]);
  });

  groups.forEach((group) => {
    let rootList: HTMLElement | null = null;
    const stack: { level: number; list: HTMLElement }[] = [];

    group.forEach((item) => {
      const level = Number(MSO_LIST.exec(item.getAttribute("style") ?? "")?.[1] ?? 1);
      const marker = Array.from(item.querySelectorAll("span")).find((s) => /mso-list:\s*ignore/i.test(s.getAttribute("style") ?? ""));
      const ordered = ORDERED_MARKER.test((marker?.textContent ?? "").replace(/ /g, " ").trim());
      marker?.remove();

      while (stack.length && stack[stack.length - 1].level > level) stack.pop();
      if (!stack.length || stack[stack.length - 1].level < level) {
        const list = doc.createElement(ordered ? "ol" : "ul");
        if (stack.length) {
          const parent = stack[stack.length - 1].list;
          const host = (parent.lastElementChild as HTMLElement | null) ?? parent.appendChild(doc.createElement("li"));
          host.appendChild(list);
        } else {
          rootList = list;
        }
        stack.push({ level, list });
      }
      const li = doc.createElement("li");
      const style = (item.getAttribute("style") ?? "").replace(/mso-[^;]*;?/gi, "");
      if (style.trim()) li.setAttribute("style", style);
      while (item.firstChild) li.appendChild(item.firstChild);
      stack[stack.length - 1].list.appendChild(li);
    });

    if (rootList) group[0].replaceWith(rootList);
    group.slice(1).forEach((item) => item.remove());
  });
};

// ---------------------------------------------------------------------------------------------
// Inline content -> runs -> minimal markup
// ---------------------------------------------------------------------------------------------

const buildImage = (el: Element, ctx: Ctx): HTMLElement | null => {
  const raw = el.getAttribute("src");
  const src = raw ? sanitizeUrl(raw, { allowDataImage: true }) : null;
  if (!src || /^(blob|cid|file):/i.test(src)) {
    ctx.stats.droppedImages += 1;
    return null;
  }
  const container = ctx.doc.createElement("div");
  container.className = IMAGE_CONTAINER_CLASS;
  container.setAttribute("contenteditable", "false");
  const img = ctx.doc.createElement("img");
  img.setAttribute("src", src);
  img.setAttribute("alt", el.getAttribute("alt") ?? "");
  const width = Number(el.getAttribute("width") ?? parseStyle(el.getAttribute("style"))["width"]?.replace(/px$/, ""));
  img.setAttribute("style", `${width > 0 ? `width: ${Math.round(width)}px; ` : ""}max-width: 100%; height: auto;`);
  container.appendChild(img);
  return container;
};

const collectInline = (node: Node, f: Formats, runs: Run[], ctx: Ctx, pre: boolean) => {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = pre ? (node as Text).data : (node as Text).data.replace(/[ \t\r\n\f]+/g, " ");
    if (text) runs.push({ kind: "text", text, f });
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as Element;
  if (isDropped(el)) return;
  const tag = el.localName;

  if (tag === "br") {
    runs.push({ kind: "br", f });
    return;
  }
  if (tag === "img") {
    const image = buildImage(el, ctx);
    if (image) runs.push({ kind: "image", node: image });
    return;
  }

  let next = merge(f, elementFormats(el, parseStyle(el.getAttribute("style")), ctx));
  if (tag === "a") {
    const raw = el.getAttribute("href");
    const href = raw && !raw.trim().startsWith("#") ? sanitizeUrl(raw) : null; // Word TOC/bookmarks -> plain text
    next = { ...next, href: href ?? undefined };
  }

  // A block nested inside inline content (e.g. <p> inside <li> or <td>): keep it on its own line.
  const block = BLOCK_TAGS.has(tag);
  if (block && runs.length && runs[runs.length - 1].kind !== "br") runs.push({ kind: "br", f });
  el.childNodes.forEach((child) => collectInline(child, next, runs, ctx, pre || tag === "pre"));
};

type Wrapper = { key: string; create: (doc: Document) => HTMLElement };

const wrappersFor = (f: Formats): Wrapper[] => {
  const list: Wrapper[] = [];
  if (f.href) {
    const href = f.href;
    list.push({
      key: `a:${href}`,
      create: (doc) => {
        const a = doc.createElement("a");
        a.setAttribute("href", href);
        a.setAttribute("target", "_blank");
        a.setAttribute("rel", "noopener noreferrer");
        return a;
      },
    });
  }
  const css: [string, string][] = [];
  if (f.color) css.push(["color", f.color]);
  if (f.background) css.push(["background-color", f.background]);
  if (f.font) css.push(["font-family", f.font]);
  if (f.size) css.push(["font-size", f.size]);
  if (css.length) {
    list.push({
      key: `span:${css.map((c) => c.join(":")).join(";")}`,
      create: (doc) => {
        const span = doc.createElement("span");
        // CSSOM validates each value: anything that isn't a real color/font is ignored, never injected.
        css.forEach(([prop, value]) => span.style.setProperty(prop, value));
        return span;
      },
    });
  }
  if (f.bold) list.push({ key: "b", create: (doc) => doc.createElement("b") });
  if (f.italic) list.push({ key: "i", create: (doc) => doc.createElement("i") });
  if (f.underline) list.push({ key: "u", create: (doc) => doc.createElement("u") });
  if (f.strike) list.push({ key: "s", create: (doc) => doc.createElement("s") });
  if (f.script) list.push({ key: f.script, create: (doc) => doc.createElement(f.script as string) });
  if (f.code) list.push({ key: "code", create: (doc) => doc.createElement("code") });
  return list;
};

const hasContent = (runs: Run[]) => runs.some((r) => r.kind !== "text" || r.text.trim() !== "");

/** Trim whitespace at the edges of a line and drop a trailing <br> (invisible in HTML). */
const tidyRuns = (runs: Run[]): Run[] => {
  const out = runs.filter((r) => r.kind !== "text" || r.text !== "");
  while (out.length && out[0].kind === "text" && !(out[0] as { text: string }).text.trim()) out.shift();
  while (out.length && out[out.length - 1].kind === "text" && !(out[out.length - 1] as { text: string }).text.trim()) out.pop();
  if (out[0]?.kind === "text") out[0] = { ...out[0], text: out[0].text.replace(/^[ \t\r\n\f]+/, "") };
  const last = out[out.length - 1];
  if (last?.kind === "text") out[out.length - 1] = { ...last, text: last.text.replace(/[ \t\r\n\f]+$/, "") };
  if (out.length > 1 && out[out.length - 1].kind === "br") out.pop();
  return out;
};

/** Append runs to `target`, sharing wrapper elements between neighbouring runs. */
const emitRuns = (runs: Run[], target: HTMLElement, ctx: Ctx) => {
  const stack: { key: string; el: HTMLElement }[] = [];
  let previousText = "";
  for (const run of runs) {
    if (run.kind === "image") {
      stack.length = 0;
      target.appendChild(run.node);
      previousText = "";
      continue;
    }
    const chain = wrappersFor(run.f);
    let shared = 0;
    while (shared < stack.length && shared < chain.length && stack[shared].key === chain[shared].key) shared++;
    stack.length = shared;
    for (let i = shared; i < chain.length; i++) {
      const el = chain[i].create(ctx.doc);
      (stack.length ? stack[stack.length - 1].el : target).appendChild(el);
      stack.push({ key: chain[i].key, el });
    }
    const parent = stack.length ? stack[stack.length - 1].el : target;
    if (run.kind === "br") {
      parent.appendChild(ctx.doc.createElement("br"));
      previousText = "";
    } else {
      // Collapse a space that would follow another space across element boundaries.
      const text = previousText.endsWith(" ") && run.text.startsWith(" ") ? run.text.slice(1) : run.text;
      if (text) parent.appendChild(ctx.doc.createTextNode(text));
      previousText = text || previousText;
    }
  }
};

/** Emit a text block; images inside it become their own blocks (an image container can't live in a <p>). */
const emitBlock = (tag: string, align: string | null, runs: Run[], out: HTMLElement, ctx: Ctx) => {
  const segments: Run[][] = [[]];
  runs.forEach((run) => {
    if (run.kind === "image") segments.push([run], []);
    else segments[segments.length - 1].push(run);
  });
  const contentful = segments.filter((s) => s[0]?.kind === "image" || hasContent(s));

  if (!contentful.length) {
    // An intentionally empty line (Word: <p>&nbsp;</p>, Docs: <br>) stays one empty paragraph.
    if (tag === "p") out.appendChild(Object.assign(ctx.doc.createElement("p"), { innerHTML: "<br>" }));
    return;
  }
  contentful.forEach((segment) => {
    if (segment[0]?.kind === "image") {
      out.appendChild((segment[0] as { node: HTMLElement }).node);
      return;
    }
    const block = ctx.doc.createElement(tag);
    if (align) block.style.textAlign = align;
    emitRuns(tag === "pre" ? segment.filter((r) => r.kind !== "text" || r.text) : tidyRuns(segment), block, ctx);
    if (!block.childNodes.length) block.appendChild(ctx.doc.createElement("br"));
    out.appendChild(block);
  });
};

// ---------------------------------------------------------------------------------------------
// Block structure
// ---------------------------------------------------------------------------------------------

const leafTag = (el: Element): string => {
  const tag = el.localName;
  if (HEADINGS.has(tag) || tag === "blockquote") return tag;
  const cls = el.getAttribute("class") ?? "";
  if (/\bMsoTitle\b/.test(cls)) return "h1";
  if (/\bMsoSubtitle\b/.test(cls)) return "h2";
  if (/\bMso(Intense)?Quote\b/.test(cls)) return "blockquote";
  return "p";
};

const buildList = (src: Element, f: Formats, ctx: Ctx): HTMLElement => {
  const tag = src.localName === "ol" ? "ol" : "ul";
  const list = ctx.doc.createElement(tag);
  list.setAttribute("style", listStyle(tag, ctx.depth));
  const start = src.getAttribute("start");
  if (tag === "ol" && start && /^\d+$/.test(start) && start !== "1") list.setAttribute("start", start);

  const inner: Ctx = { ...ctx, depth: ctx.depth + 1 };
  const listFormats = merge(f, elementFormats(src, parseStyle(src.getAttribute("style")), ctx));
  let lastItem: HTMLElement | null = null;
  const newItem = () => {
    const li = ctx.doc.createElement("li");
    li.setAttribute("style", listItemStyle);
    list.appendChild(li);
    lastItem = li;
    return li;
  };

  src.childNodes.forEach((child) => {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as Element;
      if (isDropped(el)) return;
      if (el.localName === "li") {
        const li = newItem();
        processContainer(el, li, merge(listFormats, elementFormats(el, parseStyle(el.getAttribute("style")), ctx)), inner, true);
        if (!li.childNodes.length) li.appendChild(ctx.doc.createElement("br"));
        return;
      }
      if (el.localName === "ul" || el.localName === "ol") {
        // A nested list directly inside a list (Google Docs/old HTML) belongs to the previous item.
        (lastItem ?? newItem()).appendChild(buildList(el, listFormats, inner));
        return;
      }
    }
    if (child.textContent?.trim()) processContainer(wrapInFragment(child, ctx), newItem(), listFormats, inner, true);
  });
  return list;
};

const wrapInFragment = (node: Node, ctx: Ctx): Element => {
  const holder = ctx.doc.createElement("div");
  holder.appendChild(node.cloneNode(true));
  return holder;
};

const buildTable = (src: HTMLTableElement, f: Formats, ctx: Ctx): HTMLElement | null => {
  const rows = Array.from(src.rows).filter((row) => row.cells.length);
  if (!rows.length) return null;

  const wrapper = ctx.doc.createElement("div");
  wrapper.className = TABLE_WRAPPER_CLASS;
  wrapper.setAttribute("style", "overflow-x: auto; max-width: 100%;");
  const table = ctx.doc.createElement("table");
  table.setAttribute("style", customTable);
  wrapper.appendChild(table);
  const inner: Ctx = { ...ctx, depth: 0 };

  let head: HTMLElement | null = null;
  let body: HTMLElement | null = null;
  rows.forEach((row, index) => {
    const cells = Array.from(row.cells);
    const headerRow = row.parentElement?.localName === "thead" || (index === 0 && cells.every((c) => c.localName === "th"));
    let section: HTMLElement;
    if (headerRow) section = head ?? (head = table.insertBefore(ctx.doc.createElement("thead"), table.firstChild));
    else section = body ?? (body = table.appendChild(ctx.doc.createElement("tbody")));

    const tr = ctx.doc.createElement("tr");
    cells.forEach((cell) => {
      const header = headerRow || cell.localName === "th";
      const out = ctx.doc.createElement(header ? "th" : "td");
      out.setAttribute("style", header ? tableHeaderCell : tableCell);
      const styles = parseStyle(cell.getAttribute("style"));
      const firstBlock = cell.querySelector("p, div, h1, h2, h3, h4, h5, h6");
      const align = blockAlignment(cell, styles) ?? (firstBlock ? blockAlignment(firstBlock, parseStyle(firstBlock.getAttribute("style"))) : null);
      if (align) out.style.textAlign = align;
      ["colspan", "rowspan"].forEach((attr) => {
        const value = cell.getAttribute(attr);
        if (value && /^\d+$/.test(value) && Number(value) > 1) out.setAttribute(attr, value);
      });
      processContainer(cell, out, merge(f, elementFormats(cell, styles, ctx)), inner, true);
      if (!out.childNodes.length) out.appendChild(ctx.doc.createElement("br"));
      tr.appendChild(out);
    });
    section.appendChild(tr);
  });
  return wrapper;
};

/**
 * Walk a container's children. `direct` containers (li, td, th) receive inline content directly
 * (their paragraphs are unwrapped into lines); other containers wrap inline content in <p>.
 */
const processContainer = (src: Element, out: HTMLElement, f: Formats, ctx: Ctx, direct: boolean) => {
  let group: Run[] = [];

  const flush = () => {
    if (!hasContent(group) && !group.some((r) => r.kind === "image")) {
      // A lone <br> between blocks is a blank line the author typed (Google Docs).
      if (!direct && group.some((r) => r.kind === "br")) emitBlock("p", null, [], out, ctx);
      group = [];
      return;
    }
    if (direct) emitRuns(tidyRuns(group), out, ctx);
    else emitBlock("p", null, group, out, ctx);
    group = [];
  };

  src.childNodes.forEach((child) => {
    if (child.nodeType !== Node.ELEMENT_NODE) {
      collectInline(child, f, group, ctx, false);
      return;
    }
    const el = child as Element;
    if (isDropped(el)) return;
    const tag = el.localName;
    const styles = parseStyle(el.getAttribute("style"));
    const isBlock = BLOCK_TAGS.has(tag);

    if (!isBlock && !hasBlockDescendant(el)) {
      collectInline(el, f, group, ctx, false);
      return;
    }

    const formats = merge(f, elementFormats(el, styles, ctx));

    if (tag === "ul" || tag === "ol") {
      flush();
      out.appendChild(buildList(el, formats, ctx));
    } else if (tag === "table") {
      flush();
      const table = buildTable(el as HTMLTableElement, formats, ctx);
      if (table) out.appendChild(table);
    } else if (tag === "hr") {
      flush();
      out.appendChild(ctx.doc.createElement("hr"));
    } else if (tag === "pre") {
      flush();
      const runs: Run[] = [];
      el.childNodes.forEach((c) => collectInline(c, formats, runs, ctx, true));
      emitBlock("pre", null, runs, out, ctx);
    } else if (tag === "blockquote" && hasBlockDescendant(el)) {
      flush();
      const quote = ctx.doc.createElement("blockquote");
      processContainer(el, quote, formats, ctx, false);
      if (quote.childNodes.length) out.appendChild(quote);
    } else if (!isBlock || hasBlockDescendant(el) || tag === "li" || tag === "tr" || tag === "tbody" || tag === "thead" || tag === "tfoot") {
      // Transparent wrapper (e.g. Google Docs' <b id="docs-internal-guid">, nested <div>s): its formats flow to children.
      if (!direct) flush();
      processContainer(el, out, formats, ctx, direct);
    } else if (direct) {
      // A paragraph inside a list item / table cell: same line content, separated by line breaks.
      if (hasContent(group)) group.push({ kind: "br", f });
      el.childNodes.forEach((c) => collectInline(c, formats, group, ctx, false));
    } else {
      flush();
      const runs: Run[] = [];
      el.childNodes.forEach((c) => collectInline(c, formats, runs, ctx, false));
      emitBlock(leafTag(el), blockAlignment(el, styles), runs, out, ctx);
    }
  });
  flush();
};

const isEmptyParagraph = (node: Element | null) =>
  !!node && node.localName === "p" && !node.textContent?.replace(/ /g, " ").trim() && !node.querySelector("img");

/**
 * Clean clipboard HTML. Returns "" when nothing usable remains (the caller then pastes plain text).
 * A result that is a single plain paragraph is returned as inline content, so pasting a phrase into
 * the middle of a paragraph doesn't split it.
 */
export const cleanPastedHTML = (html: string, mode: "clean" | "keep" = "clean", stats: PasteStats = { droppedImages: 0 }): string => {
  if (typeof DOMParser === "undefined") return "";
  // Parsed into an inert document: scripts never run and images never load.
  const doc = new DOMParser().parseFromString(html, "text/html");
  const ctx: Ctx = { doc, mode, depth: 0, stats };
  convertWordLists(doc.body, doc);

  const out = doc.createElement("div");
  processContainer(doc.body, out, {}, ctx, false);

  // Collapse runs of empty paragraphs and trim them at the edges.
  Array.from(out.children).forEach((child) => {
    if (isEmptyParagraph(child) && isEmptyParagraph(child.previousElementSibling)) child.remove();
  });
  while (isEmptyParagraph(out.firstElementChild)) out.firstElementChild?.remove();
  while (isEmptyParagraph(out.lastElementChild)) out.lastElementChild?.remove();

  const only = out.children.length === 1 && out.childNodes.length === 1 ? out.firstElementChild : null;
  if (only && only.localName === "p" && !only.getAttribute("style")) return only.innerHTML;
  return out.innerHTML;
};

/** Plain text -> safe HTML paragraphs (used for multi-line plain-text paste in non-native environments). */
export const textToHTML = (text: string, escape: (value: string) => string): string => {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length === 1) return escape(lines[0]);
  return lines.map((line) => `<p>${line ? escape(line) : "<br>"}</p>`).join("");
};
