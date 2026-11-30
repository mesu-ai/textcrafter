/**
 * `document.execCommand` (and content pasted from other apps) can produce deprecated
 * presentational markup such as <font color/face/size> and <strike>. These helpers rewrite it
 * to standard HTML (<span style="..."> and <s>) so the output is valid HTML5.
 */

/** Legacy <font size="1..7"> values mapped to CSS sizes. */
export const FONT_SIZE_MAP: Record<string, string> = {
  "1": "10px",
  "2": "13px",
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

const convertFont = (font: HTMLElement) => {
  const face = font.getAttribute("face");
  const size = font.getAttribute("size");
  const color = font.getAttribute("color");
  const existingStyle = font.getAttribute("style");

  if (!face && !size && !color && !existingStyle) {
    // Attribute-less <font>: just unwrap it.
    const parent = font.parentNode;
    while (font.firstChild) parent?.insertBefore(font.firstChild, font);
    font.remove();
    return;
  }

  const span = document.createElement("span");
  if (existingStyle) span.setAttribute("style", existingStyle);
  if (face) span.style.fontFamily = face;
  if (size && FONT_SIZE_MAP[size]) span.style.fontSize = FONT_SIZE_MAP[size];
  if (color) span.style.color = color;
  replaceElement(font, span);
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

  const selection = root.ownerDocument.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  const saved = range && ([range.startContainer, range.startOffset, range.endContainer, range.endOffset] as const);

  targets.forEach((el) => {
    el.style.removeProperty("background-color");
    if (!el.getAttribute("style")?.trim()) el.removeAttribute("style");
    if (el.localName === "span" && el.attributes.length === 0) el.replaceWith(...Array.from(el.childNodes));
  });

  if (!saved || !selection || !saved[0].isConnected || !saved[2].isConnected) return;
  try {
    const restored = root.ownerDocument.createRange();
    restored.setStart(saved[0], saved[1]);
    restored.setEnd(saved[2], saved[3]);
    selection.removeAllRanges();
    selection.addRange(restored);
  } catch {
    // Offsets no longer valid: leave the browser's selection as is.
  }
};

/**
 * Rewrite deprecated markup inside `root` in place.
 * Returns true if anything changed.
 */
export const normalizeDeprecatedMarkup = (root: HTMLElement): boolean => {
  let changed = false;

  root.querySelectorAll<HTMLElement>("font").forEach((font) => {
    convertFont(font);
    changed = true;
  });

  // Versions up to 2.0 leaked their editor-only "selected" class into saved image markup.
  root.querySelectorAll(".image-container.selected").forEach((image) => {
    image.classList.remove("selected");
    changed = true;
  });

  root.querySelectorAll("strike").forEach((strike) => {
    replaceElement(strike, document.createElement("s"));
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
