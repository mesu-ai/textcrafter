/**
 * `document.execCommand` (and content pasted from other apps) can produce deprecated
 * presentational markup such as <font color/face/size> and <strike>. These helpers rewrite it
 * to standard HTML (<span style="..."> and <s>) so the output is valid HTML5.
 */
import { preserveSelection } from "./selection";

/** Legacy <font size="1..7"> values mapped to CSS sizes. */
export const FONT_SIZE_MAP: Record<string, string> = {
  "1": "10px",
  "2": "14px",
  "3": "16px",
  "4": "18px",
  "5": "24px",
  "6": "32px",
  "7": "48px",
};

/** Keyword sizes Chrome emits for fontSize when styleWithCSS is on. */
const KEYWORD_SIZE_MAP: Record<string, string> = {
  "x-small": FONT_SIZE_MAP["1"],
  small: FONT_SIZE_MAP["2"],
  medium: FONT_SIZE_MAP["3"],
  large: FONT_SIZE_MAP["4"],
  "x-large": FONT_SIZE_MAP["5"],
  "xx-large": FONT_SIZE_MAP["6"],
  "xxx-large": FONT_SIZE_MAP["7"],
  "-webkit-xxx-large": FONT_SIZE_MAP["7"],
};

const replaceElement = (oldEl: Element, newEl: Element) => {
  while (oldEl.firstChild) newEl.appendChild(oldEl.firstChild);
  oldEl.replaceWith(newEl);
};

/** Returns the <span> that replaced the <font>, or null when the <font> was only unwrapped. */
const convertFont = (font: HTMLElement): HTMLElement | null => {
  const face = font.getAttribute("face");
  const size = font.getAttribute("size");
  const color = font.getAttribute("color");
  const existingStyle = font.getAttribute("style");

  if (!face && !size && !color && !existingStyle) {
    // Attribute-less <font>: just unwrap it.
    const parent = font.parentNode;
    while (font.firstChild) parent?.insertBefore(font.firstChild, font);
    font.remove();
    return null;
  }

  const span = document.createElement("span");
  if (existingStyle) span.setAttribute("style", existingStyle);
  if (face) span.style.fontFamily = face;
  if (size && FONT_SIZE_MAP[size]) span.style.fontSize = FONT_SIZE_MAP[size];
  if (color) span.style.color = color;
  replaceElement(font, span);
  return span;
};

/**
 * Keep images responsive in the exported HTML. Chrome's insertHTML drops inline styles it
 * considers redundant with the editor stylesheet (max-width/height), which would make images
 * overflow on small screens wherever the HTML is rendered without TextCrafter's CSS.
 */
export const ensureResponsiveImages = (root: HTMLElement) => {
  root.querySelectorAll<HTMLImageElement>(".image-container img").forEach((img) => {
    if (!img.style.maxWidth) img.style.maxWidth = "100%";
    if (!img.style.height) img.style.height = "auto";
  });
};

const TRANSPARENT = /^(transparent|rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\))$/i;

/**
 * Chrome's insertHTML copies a transparent `background-color` declared on the editor (or an
 * ancestor) onto every inserted inline element, and wraps bare text in `<span style=...>`.
 * A transparent background is a no-op, so drop it and unwrap spans left without attributes.
 * The selection is kept (unwrapping moves text nodes, which would collapse the caret).
 */
export const stripTransparentBackgrounds = (root: HTMLElement) => {
  const targets = Array.from(root.querySelectorAll<HTMLElement>('[style*="background"]')).filter((el) =>
    TRANSPARENT.test(el.style.backgroundColor.trim())
  );
  if (!targets.length) return;

  preserveSelection(root, () => {
    targets.forEach((el) => {
      el.style.removeProperty("background-color");
      if (!el.getAttribute("style")?.trim()) el.removeAttribute("style");
      if (el.localName === "span" && el.attributes.length === 0) el.replaceWith(...Array.from(el.childNodes));
    });
  });
};

/**
 * Rewrite deprecated markup inside `root` in place, keeping the caret where it was (this also
 * runs while the user types, e.g. when the browser's typing style produced a <font>).
 * Returns true if anything changed.
 */
export const normalizeDeprecatedMarkup = (root: HTMLElement): boolean => {
  let changed = false;

  const fonts = root.querySelectorAll<HTMLElement>("font");
  const strikes = root.querySelectorAll("strike");
  if (fonts.length || strikes.length) {
    changed = true;
    preserveSelection(root, () => {
      const replaced = new Map<Node, Node>();
      fonts.forEach((font) => {
        const span = convertFont(font);
        if (span) replaced.set(font, span);
      });
      strikes.forEach((strike) => {
        const s = document.createElement("s");
        replaceElement(strike, s);
        replaced.set(strike, s);
      });
      return replaced;
    });
  }

  // Versions up to 2.0 leaked their editor-only "selected" class into saved image markup.
  root.querySelectorAll(".image-container.selected").forEach((image) => {
    image.classList.remove("selected");
    changed = true;
  });

  root.querySelectorAll<HTMLElement>('[style*="font-size"]').forEach((el) => {
    const px = KEYWORD_SIZE_MAP[el.style.fontSize];
    if (px) {
      el.style.fontSize = px;
      changed = true;
    }
  });

  return changed;
};
