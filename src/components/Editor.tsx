import React, {
  ClipboardEvent,
  DragEvent,
  FC,
  FormEvent,
  KeyboardEvent,
  MouseEvent,
  MutableRefObject,
  PointerEvent as ReactPointerEvent,
  RefObject,
  memo,
  useCallback,
  useEffect,
  useRef,
} from "react";
import Toolbar, { EditorTheme } from "./Toolbar";
import "../styles/editor.css";
import { wrapSelection } from "../utils/wrapSelection";
import {
  getSelectionRangeIn,
  isNodeInside,
  placeCaretAfter,
  placeCaretAtEnd,
  rangeFromPoint,
  selectRange,
  toElement,
} from "../utils/selection";
import { escapeHtml, normalizeLinkUrl, sanitizeUrl } from "../utils/sanitize";
import { PasteMode, cleanPastedHTML, textToHTML } from "../utils/paste";
import { IMAGE_CONTAINER_CLASS, listItemStyle, listStyle } from "../utils/constant";
import { FONT_SIZE_MAP, ensureResponsiveImages, normalizeDeprecatedMarkup, stripTransparentBackgrounds } from "../utils/normalize";
import { ensureBlockAtCaret, ensureBlockStructure, isEmptyPlaceholder } from "../utils/blocks";
import { addColumn, addRow, deleteTable, removeColumn, removeRow } from "../utils/table";
import { useIsomorphicLayoutEffect } from "../utils/useIsomorphicLayoutEffect";

export interface EditorProps {
  value: string;
  isServer?: boolean;
  isEditable?: boolean;
  editorClassName?: string;
  toolbarClassName?: string;
  /** Shown while the editor is empty. */
  placeholder?: string;
  /**
   * "system" (default) follows the OS color scheme. Pass "light" or "dark" when your app has its own
   * theme toggle (e.g. next-themes `resolvedTheme`, or a Tailwind `dark` class).
   */
  theme?: EditorTheme;
  handleImageUpload?: (file: File) => Promise<string>;
  handleImageDelete?: (src: string) => Promise<void>;
  /**
   * How pasted content is handled.
   * - "clean" (default): keeps structure and meaningful formatting (headings, lists, tables, links,
   *   bold/italic/..., chosen colors) and drops Word/Google Docs/web print styling, so pasted
   *   content looks like content typed in the editor.
   * - "keep": like "clean", but also keeps font families and sizes.
   * - "plain": pastes text only.
   */
  pasteMode?: PasteMode;
  /** Accessible name of the writing area, for screen readers. Default "Rich text editor". */
  ariaLabel?: string;
  /**
   * Id of an element that names the writing area (e.g. your visible label). A `<label for>` can't
   * name a contentEditable element, so use this instead. Takes precedence over `ariaLabel`.
   */
  ariaLabelledBy?: string;
  /**
   * Adds a handle at the bottom-right corner that resizes the writing area vertically (mouse,
   * touch, or arrow keys when focused). The area then has a fixed height and scrolls its content.
   * Off by default: the area keeps growing with its content.
   */
  resizable?: boolean;
  /** Starting height when `resizable` (number = px, or any CSS length). Default 300. */
  height?: number | string;
  /** Smallest height the handle allows when `resizable`. Default 150. */
  minHeight?: number | string;
  /** Largest height the handle allows when `resizable`. No limit by default. */
  maxHeight?: number | string;
  /** Called with the new height in px after the user resizes (drag end or arrow key). */
  onResize?: (height: number) => void;
  onChange: (content: string) => void;
}

const IMAGE_CONTAINER = IMAGE_CONTAINER_CLASS;
const SELECTED = "tc-selected";
/** Hit areas of the CSS pseudo-element controls (keep in sync with editor.css). */
const DELETE_ZONE = { width: 60, height: 30 };
const RESIZE_ZONE = 20;
const MIN_IMAGE_WIDTH = 50;
/** Resizable mode defaults; the starting height matches the CSS min-height of a non-resizable editor. */
const DEFAULT_HEIGHT = 300;
const DEFAULT_MIN_HEIGHT = 150;
/** Arrow-key steps (px) for the editor resize handle; Shift uses the large step. */
const RESIZE_KEY_STEP = 10;
const RESIZE_KEY_STEP_LARGE = 50;
/** Content longer than this is never "empty" (skips building textContent on every keystroke). */
const EMPTY_CHECK_MAX_LENGTH = 100;

/** Commands that must produce CSS (<span style>) instead of deprecated <font> tags. */
const STYLE_WITH_CSS_COMMANDS = new Set(["foreColor", "hiliteColor", "backColor", "fontName", "fontSize"]);

/** CSS property each style command sets; used for the typing style at a collapsed caret. */
const TYPING_STYLE_PROPERTY: Record<string, string> = {
  fontName: "font-family",
  fontSize: "font-size",
  foreColor: "color",
  hiliteColor: "background-color",
  backColor: "background-color",
};

/** Marks the span inserted for a typing style until the caret has been moved into it. */
const TYPING_MARK = "data-tc-typing";

/**
 * The CSS declaration a style command stands for, or null if the value is not valid CSS.
 * Font sizes arrive as the menu's 1-7 keys and become the px size shown in the menu.
 */
const typingDeclaration = (command: string, value?: string): [string, string] | null => {
  const property = TYPING_STYLE_PROPERTY[command];
  if (!property || !value || typeof document === "undefined") return null;
  const cssValue = command === "fontSize" ? FONT_SIZE_MAP[value] ?? (/^\d+(\.\d+)?px$/.test(value) ? value : "") : value;
  const probe = document.createElement("span").style;
  probe.setProperty(property, cssValue);
  const parsed = probe.getPropertyValue(property);
  return parsed ? [property, parsed] : null;
};

/** A style picked at a collapsed caret; applied to the text typed next at that exact position. */
interface TypingStyle {
  node: Node;
  offset: number;
  declarations: Record<string, string>;
}


/** `document.execCommand` is deprecated and missing in some environments (jsdom/SSR); never let it throw. */
const exec = (command: string, value?: string): boolean => {
  if (typeof document === "undefined" || typeof document.execCommand !== "function") return false;
  try {
    return document.execCommand(command, false, value);
  } catch {
    return false;
  }
};

const execWithCss = (command: string, value?: string): boolean => {
  exec("styleWithCSS", "true");
  const ok = exec(command, value);
  exec("styleWithCSS", "false");
  return ok;
};

const readFileAsDataURL = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const altFromFile = (file?: File) => (file?.name ? file.name.replace(/\.[^.]+$/, "") : "image");

const buildImageHTML = (src: string, alt: string) =>
  `<div class="${IMAGE_CONTAINER}" contenteditable="false">` +
  `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" style="width: 300px; max-width: 100%; height: auto;">` +
  `</div>`;

const BLOCK_HTML = /<(p|h[1-6]|ul|ol|div|table|blockquote|pre|hr)[\s>]/i;
/** Blocks that Chrome's insertHTML wrongly nests block content into once they are empty. */
const MERGE_TARGETS = "h1, h2, h3, h4, h5, h6, blockquote, pre";
const STYLE_MARK = "data-tc-style";

const isBlank = (text: string) => !text.replace(/ /g, " ").trim();

/**
 * Chrome's insertHTML puts block content *inside* the target heading/quote when that block is empty,
 * or would be emptied by replacing the selection (e.g. select-all starting at a heading):
 * `<h2><p>..</p><ul>..</ul></h2>`. Verified: non-empty targets and paragraphs are handled correctly.
 * In exactly that case, the target line is turned into a <p> first and the selection is restored.
 */
const avoidNestingInEmptiedBlock = (editor: HTMLElement) => {
  const range = getSelectionRangeIn(editor);
  if (!range) return;

  const block =
    range.startContainer === editor
      ? (editor.childNodes[range.startOffset] as Element | undefined) ?? null
      : toElement(range.startContainer)?.closest(MERGE_TARGETS) ?? null;
  if (!block || block.nodeType !== Node.ELEMENT_NODE || !block.matches(MERGE_TARGETS) || !editor.contains(block)) return;

  const before = document.createRange();
  before.selectNodeContents(block);
  if (range.startContainer !== editor) before.setEnd(range.startContainer, range.startOffset);
  const endInside = block.contains(range.endContainer);
  const after = document.createRange();
  after.selectNodeContents(block);
  if (endInside) after.setStart(range.endContainer, range.endOffset);
  const emptied = isBlank(before.toString()) && (!endInside || isBlank(after.toString()));
  if (!emptied && !isBlank(block.textContent ?? "")) return;

  const parent = block.parentNode;
  const previous = block.previousSibling;
  const { collapsed, endContainer, endOffset } = range;

  const caret = document.createRange();
  caret.selectNodeContents(block);
  caret.collapse(true);
  selectRange(caret);
  if (!exec("formatBlock", "<p>")) {
    selectRange(range);
    return;
  }

  const replacement = previous ? previous.nextSibling : parent?.firstChild;
  if (!replacement) return;
  const restored = document.createRange();
  restored.setStart(replacement, 0);
  if (collapsed) restored.collapse(true);
  else if (endInside) restored.setEnd(replacement, replacement.childNodes.length);
  else restored.setEnd(endContainer, endOffset);
  selectRange(restored);
};

/** Copy every inline style into a data attribute that the browser's insertHTML leaves alone. */
const markStyles = (html: string): string => {
  if (!html.includes("style=") || typeof document === "undefined") return html;
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content.querySelectorAll("[style]").forEach((el) => el.setAttribute(STYLE_MARK, el.getAttribute("style") ?? ""));
  return template.innerHTML;
};

/** Put the original inline styles back after insertion. */
const restoreStyles = (root: HTMLElement) => {
  root.querySelectorAll(`[${STYLE_MARK}]`).forEach((el) => {
    el.setAttribute("style", el.getAttribute(STYLE_MARK) ?? "");
    el.removeAttribute(STYLE_MARK);
  });
};

const toCssSize = (value: number | string) => (typeof value === "number" ? `${value}px` : value);

interface HeightBounds {
  min: number;
  max: number;
}

/** The editor's min/max height in px, read from the computed style so any CSS unit works. */
const heightBounds = (editor: HTMLElement): HeightBounds => {
  const style = getComputedStyle(editor);
  const max = parseFloat(style.maxHeight); // "none" -> NaN
  return { min: parseFloat(style.minHeight) || 0, max: Number.isFinite(max) ? max : Number.POSITIVE_INFINITY };
};

/**
 * The editor's layout height in CSS px, and the on-screen size of one CSS px. A `transform` or
 * `zoom` on an ancestor makes the bounding rect differ from the CSS size, while pointer moves are in
 * screen px. jsdom has no layout (offsetHeight 0), so it falls back to the rect, unscaled.
 */
const measureHeight = (editor: HTMLElement): { height: number; scale: number } => {
  const onScreen = editor.getBoundingClientRect().height;
  const layout = editor.offsetHeight;
  if (!layout) return { height: onScreen, scale: 1 };
  return { height: layout, scale: onScreen / layout || 1 };
};

/** Write a clamped px height on the content element (never part of the emitted HTML). */
const applyHeight = (editor: HTMLElement, bounds: HeightBounds, height: number): number => {
  const next = Math.round(Math.min(bounds.max, Math.max(bounds.min, height)));
  editor.style.height = `${next}px`;
  return next;
};

/**
 * Expose the height on the resize handle: a focusable separator needs a value. Written to the DOM
 * directly, like the height itself, so resizing never renders. `aria-valuetext` is set because a
 * separator without `aria-valuemax` would otherwise be announced as a percentage of 100.
 */
const setHeightValue = (handle: HTMLElement, bounds: HeightBounds, height: number) => {
  const now = Math.round(height);
  handle.setAttribute("aria-valuenow", String(now));
  handle.setAttribute("aria-valuetext", `${now} pixels`);
  handle.setAttribute("aria-valuemin", String(Math.round(bounds.min)));
  if (Number.isFinite(bounds.max)) handle.setAttribute("aria-valuemax", String(Math.round(bounds.max)));
  else handle.removeAttribute("aria-valuemax");
};

const preventDefault = (event: { preventDefault: () => void }) => event.preventDefault();

const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");

/**
 * Toggle `data-empty` (drives the placeholder) without touching the DOM when nothing changed.
 * Returns whether the content is empty (no text, image, table, rule or list item).
 */
const updateEmptyState = (editor: HTMLElement, html: string): boolean => {
  const empty =
    html.length < EMPTY_CHECK_MAX_LENGTH && !editor.textContent?.trim() && !editor.querySelector("img, table, hr, li");
  const next = String(empty);
  if (editor.getAttribute("data-empty") !== next) editor.setAttribute("data-empty", next);
  return empty;
};

/** Block-structure and deprecated-markup cleanup after commands, paste and drops (keeps the caret). */
const normalizeContent = (editor: HTMLElement) => {
  normalizeDeprecatedMarkup(editor);
  ensureBlockStructure(editor);
};

interface LatestProps {
  onChange: (content: string) => void;
  isServer: boolean;
  isEditable: boolean;
  handleImageUpload?: (file: File) => Promise<string>;
  handleImageDelete?: (src: string) => Promise<void>;
  pasteMode: PasteMode;
  onResize?: (height: number) => void;
}

interface EditorViewProps {
  contentRef: RefObject<HTMLDivElement | null>;
  /** Last HTML emitted (or applied from `value`), shared with the outer component. */
  lastHtmlRef: MutableRefObject<string | undefined>;
  /** Latest callbacks/flags; read at call time so they never need to be props. */
  latest: MutableRefObject<LatestProps>;
  isEditable: boolean;
  editorClassName?: string;
  toolbarClassName?: string;
  placeholder?: string;
  theme: EditorTheme;
  ariaLabel: string;
  ariaLabelledBy?: string;
  resizable: boolean;
  height?: number | string;
  minHeight?: number | string;
  maxHeight?: number | string;
}

/**
 * The editor UI. Memoized and fed only stable props, so it does NOT re-render while the user types
 * (even when the parent passes a new inline `onChange` on every render). It re-renders only when
 * `isEditable`, a class name, the placeholder, the theme or a resizable-mode prop changes.
 */
const EditorView = memo(function EditorView({
  contentRef,
  lastHtmlRef,
  latest,
  isEditable,
  editorClassName,
  toolbarClassName,
  placeholder,
  theme,
  ariaLabel,
  ariaLabelledBy,
  resizable,
  height,
  minHeight,
  maxHeight,
}: EditorViewProps) {
  /** Last selection inside *this* editor; restored before commands run (focus may be in a toolbar input). */
  const savedRangeRef = useRef<Range | null>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const selectedImageRef = useRef<HTMLElement | null>(null);
  const dragDepthRef = useRef(0);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const heightDragCleanupRef = useRef<(() => void) | null>(null);
  const heightHandleRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const typingStyleRef = useRef<TypingStyle | null>(null);

  const emitChange = useCallback(() => {
    const editor = contentRef.current;
    if (!editor) return;
    const selected = selectedImageRef.current?.isConnected ? selectedImageRef.current : null;
    // Strip editor-only state (selected-image outline) from the consumer's HTML; one serialization either way.
    selected?.classList.remove(SELECTED);
    const html = editor.innerHTML;
    selected?.classList.add(SELECTED);
    // An empty editor still holds a paragraph for the caret (<p><br></p>); report it as "" so
    // "required" checks in forms keep treating it as empty.
    const output = updateEmptyState(editor, html) ? "" : html;
    if (output === lastHtmlRef.current) return;
    lastHtmlRef.current = output;
    latest.current.onChange(output);
  }, [contentRef, lastHtmlRef, latest]);

  const saveSelection = useCallback(() => {
    const range = getSelectionRangeIn(contentRef.current);
    if (range) savedRangeRef.current = range.cloneRange();
    // A typing style belongs to one caret position; moving the caret inside the editor drops it.
    const pending = typingStyleRef.current;
    if (pending && range && !(range.collapsed && range.startContainer === pending.node && range.startOffset === pending.offset)) {
      typingStyleRef.current = null;
    }
  }, [contentRef]);

  // Remember the selection while it is inside this editor. `selectionchange` is async, so it is
  // also saved synchronously on mousedown/click (capture) and on blur, before focus moves away.
  useEffect(() => {
    document.addEventListener("selectionchange", saveSelection);
    return () => {
      document.removeEventListener("selectionchange", saveSelection);
      resizeCleanupRef.current?.();
      heightDragCleanupRef.current?.();
    };
  }, [saveSelection]);

  /** Focus the editor and put the selection back where the user left it. */
  const restoreSelection = useCallback(
    (preferred?: Range | null): Range => {
      const editor = contentRef.current as HTMLDivElement;
      const isUsable = (range?: Range | null): range is Range =>
        !!range && isNodeInside(editor, range.commonAncestorContainer);

      const current = getSelectionRangeIn(editor);
      const target = isUsable(preferred)
        ? preferred
        : current ?? (isUsable(savedRangeRef.current) ? savedRangeRef.current : null);

      if (document.activeElement !== editor) editor.focus({ preventScroll: true });
      if (target) {
        selectRange(target);
        return target;
      }
      return placeCaretAtEnd(editor);
    },
    [contentRef]
  );

  /**
   * Insert HTML at the selection; native first (keeps undo history), manual Range fallback.
   *
   * Chrome's insertHTML has two quirks this works around:
   * - It deletes inline styles that match the page's CSS (e.g. Tailwind's `border: 0 solid` reset
   *   removes `border-style` from table cells), so saved HTML would render differently elsewhere.
   *   Styles are carried in a data attribute and restored after insertion.
   * - Block content inserted into an empty heading/quote line ends up nested inside it
   *   (<h2><p>..</p><table>..</table></h2>). That line is turned into a paragraph first.
   */
  const insertHTML = useCallback(
    (html: string) => {
      const editor = contentRef.current;
      if (!editor) return;

      if (BLOCK_HTML.test(html)) avoidNestingInEmptiedBlock(editor);

      if (exec("insertHTML", markStyles(html))) {
        restoreStyles(editor);
        stripTransparentBackgrounds(editor);
        return;
      }

      // Like the native command, replace the empty-editor placeholder instead of adding after it.
      if (isEmptyPlaceholder(editor)) editor.textContent = "";
      const range = getSelectionRangeIn(editor) ?? placeCaretAtEnd(editor);
      range.deleteContents();
      const fragment = range.createContextualFragment(html);
      const last = fragment.lastChild; // read before insertion empties the fragment
      range.insertNode(fragment);
      if (last) placeCaretAfter(last);
    },
    [contentRef]
  );

  /**
   * Insert typed text wrapped in the pending typing style: `<span style="font-size: 48px;">a</span>`,
   * then leave the caret at the end of that text, so the following keystrokes land in the same span.
   * Goes through insertHTML, so it is one native undo step like any typed character.
   */
  const insertStyledText = useCallback(
    (text: string, declarations: Record<string, string>) => {
      const editor = contentRef.current;
      if (!editor) return;
      const span = document.createElement("span");
      Object.entries(declarations).forEach(([property, value]) => span.style.setProperty(property, value));
      span.setAttribute(TYPING_MARK, "");
      // A trailing space alone would collapse (the caret would not move); browsers type it as &nbsp; too.
      span.textContent = text.replace(/ $/, "\u00a0");
      insertHTML(span.outerHTML);

      const inserted = editor.querySelector<HTMLElement>(`[${TYPING_MARK}]`);
      if (!inserted) return;
      inserted.removeAttribute(TYPING_MARK);
      const textNode = inserted.lastChild;
      if (textNode) {
        const caret = document.createRange();
        caret.setStart(textNode, textNode.nodeType === Node.TEXT_NODE ? (textNode as Text).length : textNode.childNodes.length);
        caret.collapse(true);
        selectRange(caret);
      }
    },
    [contentRef, insertHTML]
  );

  // A style picked at a collapsed caret (font, size, colors) is applied to the next typed text here,
  // instead of the browser's typing style: that one produces <font size="7"> with legacy sizes.
  useEffect(() => {
    const editor = contentRef.current;
    if (!editor) return;
    const onBeforeInput = (event: InputEvent) => {
      const pending = typingStyleRef.current;
      if (!pending) return;
      typingStyleRef.current = null; // any input consumes it (or makes it stale)
      if (event.inputType !== "insertText" || !event.data || event.isComposing || !latest.current.isEditable) return;
      const range = getSelectionRangeIn(editor);
      if (!range || !range.collapsed || range.startContainer !== pending.node || range.startOffset !== pending.offset) return;
      event.preventDefault(); // no `input` event follows, so normalize and emit here
      insertStyledText(event.data, pending.declarations);
      ensureBlockAtCaret(editor, getSelectionRangeIn(editor));
      emitChange();
    };
    editor.addEventListener("beforeinput", onBeforeInput);
    return () => editor.removeEventListener("beforeinput", onBeforeInput);
  }, [contentRef, emitChange, insertStyledText, latest]);

  const insertLink = useCallback(
    (raw: string) => {
      const editor = contentRef.current;
      const href = normalizeLinkUrl(raw);
      if (!editor || !href) return;
      const range = getSelectionRangeIn(editor);

      // Caret inside an existing link: edit it instead of nesting a new one.
      const existing = toElement(range?.startContainer ?? null)?.closest("a");
      if (existing && editor.contains(existing)) {
        existing.setAttribute("href", href);
        existing.setAttribute("target", "_blank");
        existing.setAttribute("rel", "noopener noreferrer");
        return;
      }

      if (!range || range.collapsed) {
        insertHTML(`<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(raw.trim())}</a>`);
        return;
      }

      if (!exec("createLink", href)) {
        wrapSelection("a", { href, target: "_blank", rel: "noopener noreferrer" });
        return;
      }
      editor.querySelectorAll("a[href]").forEach((anchor) => {
        if (anchor.getAttribute("href") === href) {
          anchor.setAttribute("target", "_blank");
          anchor.setAttribute("rel", "noopener noreferrer");
        }
      });
    },
    [contentRef, insertHTML]
  );

  const toggleList = useCallback(
    (command: string) => {
      const editor = contentRef.current;
      if (!editor) return;
      exec(command);
      const list = toElement(getSelectionRangeIn(editor)?.commonAncestorContainer ?? null)?.closest("ul, ol");
      if (!list || !editor.contains(list)) return;
      // Same markup as pasted lists (shared helper), so all lists in a document look alike.
      list.setAttribute("style", listStyle(list.localName === "ol" ? "ol" : "ul", 0));
      list.querySelectorAll("li").forEach((item) => item.setAttribute("style", listItemStyle));
    },
    [contentRef]
  );

  const applyCommand = useCallback(
    (command: string, value?: string) => {
      const editor = contentRef.current;
      if (!editor || !latest.current.isEditable) return;
      const range = restoreSelection();

      // Font/size/color at a collapsed caret: nothing to style yet. Remember it for the next typed
      // text (see onBeforeInput); several picks at the same caret combine.
      if (STYLE_WITH_CSS_COMMANDS.has(command) && range.collapsed) {
        const declaration = typingDeclaration(command, value);
        if (!declaration) return;
        const pending = typingStyleRef.current;
        const samePlace = pending && pending.node === range.startContainer && pending.offset === range.startOffset;
        typingStyleRef.current = {
          node: range.startContainer,
          offset: range.startOffset,
          declarations: { ...(samePlace ? pending.declarations : {}), [declaration[0]]: declaration[1] },
        };
        return;
      }

      switch (command) {
        case "createLink":
          if (value) insertLink(value);
          break;
        case "formatBlock":
          // Angle brackets are required by older Safari/Firefox and accepted everywhere.
          if (value) exec("formatBlock", `<${value}>`);
          break;
        case "insertHTML":
          if (value) insertHTML(value);
          break;
        case "insertText":
          if (value && !exec("insertText", value)) insertHTML(escapeHtml(value));
          break;
        case "insertUnorderedList":
        case "insertOrderedList":
          toggleList(command);
          break;
        case "addRow":
          addRow(editor, range);
          break;
        case "removeRow":
          removeRow(editor, range);
          break;
        case "addColumn":
          addColumn(editor, range);
          break;
        case "removeColumn":
          removeColumn(editor, range);
          break;
        case "deleteTable":
          deleteTable(editor, range);
          break;
        default:
          if (STYLE_WITH_CSS_COMMANDS.has(command)) {
            if (!execWithCss(command, value) && command === "hiliteColor") execWithCss("backColor", value);
          } else {
            exec(command, value);
          }
      }

      normalizeContent(editor);
      if (command === "insertHTML") ensureResponsiveImages(editor);
      emitChange();
    },
    [contentRef, emitChange, insertHTML, insertLink, latest, restoreSelection, toggleList]
  );

  /** Upload (or inline as base64) image files, then insert them together at `target`. */
  const insertImageFiles = useCallback(
    async (files: File[], target: Range | null) => {
      const images = files.filter((file) => file.type.startsWith("image/"));
      if (images.length === 0) return;
      const { isServer, handleImageUpload } = latest.current;

      const sources = await Promise.all(
        images.map(async (file) => {
          try {
            const src = isServer && handleImageUpload ? await handleImageUpload(file) : await readFileAsDataURL(file);
            return sanitizeUrl(src, { allowDataImage: true });
          } catch (error) {
            console.error("[textcrafter] Image upload failed:", error);
            return null;
          }
        })
      );

      const html = sources.map((src, index) => (src ? buildImageHTML(src, altFromFile(images[index])) : "")).join("");
      const editor = contentRef.current;
      if (!html || !editor || !latest.current.isEditable) return;

      restoreSelection(target);
      insertHTML(html);
      ensureResponsiveImages(editor);
      ensureBlockStructure(editor);
      emitChange();
    },
    [contentRef, emitChange, insertHTML, latest, restoreSelection]
  );

  const insertImageFromDevice = useCallback(
    (file: File) => {
      void insertImageFiles([file], savedRangeRef.current);
    },
    [insertImageFiles]
  );

  const insertImageFromURL = useCallback(
    (url: string) => {
      const src = sanitizeUrl(url, { allowDataImage: true });
      const editor = contentRef.current;
      if (!src || !editor || !latest.current.isEditable) return;
      restoreSelection();
      insertHTML(buildImageHTML(src, "image"));
      ensureResponsiveImages(editor);
      ensureBlockStructure(editor);
      emitChange();
    },
    [contentRef, emitChange, insertHTML, latest, restoreSelection]
  );

  // ---- Drag & drop (scoped to this editor instance; overlay toggled without a React render) ----

  const setOverlay = (visible: boolean) => overlayRef.current?.classList.toggle("tc-drop-overlay-visible", visible);

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event) || !isEditable) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setOverlay(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event) || !isEditable) return; // let native text drag & drop work
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    // dragleave also fires when moving over child elements; count depth to avoid flicker.
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setOverlay(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault(); // never let the browser navigate to the dropped file
    dragDepthRef.current = 0;
    setOverlay(false);
    const editor = contentRef.current;
    if (!editor || !isEditable) return;

    // Insert where the pointer is, in the editor that received the drop.
    let range = rangeFromPoint(event.clientX, event.clientY);
    if (range && !isNodeInside(editor, range.startContainer)) range = null;
    const insideImage = toElement(range?.startContainer ?? null)?.closest(`.${IMAGE_CONTAINER}`);
    if (range && insideImage) {
      range.setStartAfter(insideImage);
      range.collapse(true);
    }
    void insertImageFiles(Array.from(event.dataTransfer.files), range ?? savedRangeRef.current);
  };

  // Enter should create <p> (like the toolbar and paste output), not Chrome's default <div>.
  // The setting is document-wide, so the previous value is restored when the editor loses focus.
  const previousSeparatorRef = useRef<string | null>(null);
  const applyParagraphSeparator = () => {
    try {
      previousSeparatorRef.current =
        typeof document.queryCommandValue === "function" ? document.queryCommandValue("defaultParagraphSeparator") || null : null;
    } catch {
      previousSeparatorRef.current = null;
    }
    exec("defaultParagraphSeparator", "p");
  };
  const restoreParagraphSeparator = () => {
    const previous = previousSeparatorRef.current;
    previousSeparatorRef.current = null;
    if (previous && previous !== "p") exec("defaultParagraphSeparator", previous);
  };

  /** Insert plain text; newlines become paragraphs (native insertText keeps undo history). */
  const insertPlainText = (text: string) => {
    if (!text) return;
    if (!exec("insertText", text)) insertHTML(textToHTML(text, escapeHtml));
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const editor = contentRef.current;
    const data = event.clipboardData;
    if (!editor || !data || !isEditable) return;
    const types = Array.from(data.types ?? []);
    const files = Array.from(data.files ?? []).filter((file) => file.type.startsWith("image/"));

    // Copied image (no text alongside). Office apps also put a picture of copied *text* on the
    // clipboard; in that case the text wins.
    if (files.length && !types.includes("text/plain")) {
      event.preventDefault();
      void insertImageFiles(files, getSelectionRangeIn(editor)?.cloneRange() ?? null);
      return;
    }

    const text = data.getData("text/plain");
    const html = types.includes("text/html") ? data.getData("text/html") : "";
    const mode = latest.current.pasteMode;
    event.preventDefault();

    const stats = { droppedImages: 0 };
    const clean = mode !== "plain" && html ? cleanPastedHTML(html, mode, stats) : "";
    if (stats.droppedImages) {
      console.warn(
        `[textcrafter] ${stats.droppedImages} pasted image(s) were skipped: their source is a local file the reader can't load. Insert them with the image button instead.`
      );
    }
    if (clean) {
      insertHTML(clean);
      ensureResponsiveImages(editor);
    } else {
      insertPlainText(text);
    }
    normalizeContent(editor);
    emitChange();
  };

  const handleInput = (event: FormEvent<HTMLDivElement>) => {
    const editor = contentRef.current;
    if (!editor) return;
    const inputType = (event.nativeEvent as InputEvent).inputType;
    if (!inputType || /^(insertFrom|format|history)/.test(inputType)) {
      // Paste, drop, browser formatting and undo can bring in any markup: full cleanup.
      normalizeContent(editor);
    } else {
      // Plain typing: only look at the caret (ancestor walks, no document queries), so keystrokes
      // stay O(1) in DOM queries. A browser typing style can still put a <font> around the caret,
      // and typing into an emptied editor creates a bare top-level line.
      const range = getSelectionRangeIn(editor);
      const font = toElement(range?.startContainer ?? null)?.closest("font");
      if (font && editor.contains(font)) normalizeDeprecatedMarkup(editor);
      ensureBlockAtCaret(editor, range);
    }
    emitChange();
  };

  // ---- Image selection, deletion and resizing ----

  const clearImageSelection = () => {
    selectedImageRef.current?.classList.remove(SELECTED);
    selectedImageRef.current = null;
  };

  const selectImage = (container: HTMLElement) => {
    clearImageSelection();
    container.classList.add(SELECTED);
    selectedImageRef.current = container;
  };

  const removeImage = (container: HTMLElement) => {
    const src = container.querySelector("img")?.getAttribute("src");
    if (selectedImageRef.current === container) selectedImageRef.current = null;
    container.remove();
    emitChange();
    const { isServer, handleImageDelete } = latest.current;
    if (isServer && handleImageDelete && src) {
      Promise.resolve(handleImageDelete(src)).catch((error) => console.error("[textcrafter] Image delete failed:", error));
    }
  };

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const container = (event.target as HTMLElement).closest<HTMLElement>(`.${IMAGE_CONTAINER}`);
    const wasSelected = !!container && container === selectedImageRef.current;
    clearImageSelection();
    if (!container || !isEditable || !contentRef.current?.contains(container)) return;

    const rect = container.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    // The "remove" badge is a ::after pseudo-element in the top-right corner. It is visible on hover,
    // or once selected on touch devices (no hover), so a first tap there only selects the image.
    const canHover = typeof window.matchMedia !== "function" || window.matchMedia("(hover: hover)").matches;
    if ((wasSelected || canHover) && x >= rect.width - DELETE_ZONE.width && y <= DELETE_ZONE.height) {
      removeImage(container);
    } else {
      selectImage(container);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const selected = selectedImageRef.current;
    if (!selected) return;
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      removeImage(selected);
    } else if (event.key === "Escape" || event.key.length === 1) {
      clearImageSelection();
    }
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isEditable) return;
    const container = (event.target as HTMLElement).closest<HTMLElement>(`.${IMAGE_CONTAINER}.${SELECTED}`);
    const img = container?.querySelector("img");
    const editor = contentRef.current;
    if (!container || !img || !editor) return;

    const rect = container.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < rect.width - RESIZE_ZONE || y < rect.height - RESIZE_ZONE) return;

    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = img.getBoundingClientRect().width;
    const maxWidth = editor.clientWidth || Number.POSITIVE_INFINITY;
    let frame = 0;
    let pendingX = startX;

    // Apply at most one width change per animation frame while dragging.
    const applyWidth = () => {
      frame = 0;
      const width = Math.min(maxWidth, Math.max(MIN_IMAGE_WIDTH, startWidth + pendingX - startX));
      img.style.width = `${Math.round(width)}px`;
      img.style.height = "auto"; // keep aspect ratio, also when max-width kicks in
    };
    const onMove = (moveEvent: PointerEvent) => {
      pendingX = moveEvent.clientX;
      if (!frame) frame = typeof requestAnimationFrame === "function" ? requestAnimationFrame(applyWidth) : (applyWidth(), 0);
    };
    const cleanup = () => {
      if (frame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      frame = 0;
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      resizeCleanupRef.current = null;
    };
    const onUp = () => {
      const hadPendingFrame = frame !== 0;
      cleanup();
      if (hadPendingFrame) applyWidth(); // flush the last position
      emitChange();
    };
    resizeCleanupRef.current?.();
    resizeCleanupRef.current = cleanup;
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
  };

  // ---- Editor height (resizable mode; written to the DOM directly, no React render while dragging) ----

  /** Set a clamped height and mirror it on the handle's ARIA value. */
  const resizeTo = (editor: HTMLElement, bounds: HeightBounds, height: number): number => {
    const next = applyHeight(editor, bounds, height);
    if (heightHandleRef.current) setHeightValue(heightHandleRef.current, bounds, next);
    return next;
  };

  /** Refresh the handle's ARIA value from the rendered height (mount, size props, focus). */
  const syncHeightValue = useCallback(() => {
    const editor = contentRef.current;
    const handle = heightHandleRef.current;
    if (editor && handle) setHeightValue(handle, heightBounds(editor), measureHeight(editor).height);
  }, [contentRef]);

  useIsomorphicLayoutEffect(() => {
    if (resizable) syncHeightValue();
  }, [resizable, height, minHeight, maxHeight, syncHeightValue]);

  const handleHeightPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const editor = contentRef.current;
    // Primary button only: a right-click would resize while the context menu is open.
    if (!editor || event.button !== 0) return;
    event.preventDefault();
    const bounds = heightBounds(editor);
    const startY = event.clientY;
    const { height: startHeight, scale } = measureHeight(editor);
    let pendingY = startY;
    let frame = 0;
    let resized: number | null = null;

    // Apply at most one height change per animation frame while dragging. The pointer moves in
    // screen px; divide by the scale to get CSS px.
    const apply = () => {
      frame = 0;
      resized = resizeTo(editor, bounds, startHeight + (pendingY - startY) / scale);
    };
    const onMove = (moveEvent: PointerEvent) => {
      pendingY = moveEvent.clientY;
      if (!frame) frame = typeof requestAnimationFrame === "function" ? requestAnimationFrame(apply) : (apply(), 0);
    };
    const cleanup = () => {
      if (frame && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      frame = 0;
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      heightDragCleanupRef.current = null;
    };
    const onUp = () => {
      const hadPendingFrame = frame !== 0;
      cleanup();
      if (hadPendingFrame) apply(); // flush the last position
      if (resized !== null) latest.current.onResize?.(resized);
    };
    heightDragCleanupRef.current?.();
    heightDragCleanupRef.current = cleanup;
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
  };

  /** Arrow keys step the height (Shift: larger steps); Home/End jump to the min/max height. */
  const handleHeightKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const editor = contentRef.current;
    if (!editor) return;
    const bounds = heightBounds(editor);
    const step = event.shiftKey ? RESIZE_KEY_STEP_LARGE : RESIZE_KEY_STEP;
    let target: number;
    if (event.key === "ArrowDown") target = measureHeight(editor).height + step;
    else if (event.key === "ArrowUp") target = measureHeight(editor).height - step;
    else if (event.key === "Home") target = bounds.min;
    else if (event.key === "End" && Number.isFinite(bounds.max)) target = bounds.max;
    else return;
    event.preventDefault();
    latest.current.onResize?.(resizeTo(editor, bounds, target));
  };

  // React only writes these when a prop changes, so a dragged height survives unrelated re-renders.
  const contentStyle = resizable
    ? {
        height: toCssSize(height ?? DEFAULT_HEIGHT),
        minHeight: toCssSize(minHeight ?? DEFAULT_MIN_HEIGHT),
        maxHeight: maxHeight === undefined ? undefined : toCssSize(maxHeight),
      }
    : undefined;

  return (
    <div
      ref={rootRef}
      className={`textcrafter${isEditable ? " tc-editable" : ""}${resizable ? " tc-resizable" : ""} ${editorClassName ?? "tc-frame"}`}
      data-textcrafter-theme={theme === "system" ? undefined : theme}
      onMouseDownCapture={saveSelection}
      onClickCapture={saveSelection}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <Toolbar
        onCommand={applyCommand}
        onInsertImageFromDevice={insertImageFromDevice}
        onInsertImageFromURL={insertImageFromURL}
        toolbarClassName={toolbarClassName}
        editorRef={contentRef}
        disabled={!isEditable}
        theme={theme}
      />

      <div ref={overlayRef} className="tc-drop-overlay" aria-hidden="true">
        Drop Your Image Here
      </div>

      <div
        className="tc-content"
        data-testid="editor"
        data-placeholder={placeholder}
        ref={contentRef}
        style={contentStyle}
        contentEditable={isEditable}
        suppressContentEditableWarning
        role="textbox"
        aria-label={ariaLabelledBy ? undefined : ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-multiline="true"
        aria-readonly={!isEditable}
        aria-placeholder={placeholder}
        onInput={handleInput}
        onPaste={handlePaste}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        onPointerDown={handlePointerDown}
        onFocus={applyParagraphSeparator}
        onBlur={(event) => {
          restoreParagraphSeparator();
          saveSelection();
          clearImageSelection();
          // Focus moving to a toolbar control (e.g. a color picker) keeps the typing style; leaving
          // the editor drops it.
          if (!rootRef.current?.contains(event.relatedTarget as Node | null)) typingStyleRef.current = null;
        }}
      />

      {resizable && (
        <div
          ref={heightHandleRef}
          className="tc-resize-handle"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize editor"
          title="Drag to resize"
          tabIndex={0}
          // The rendered height can change without a resize (e.g. a "vh" height); refresh the value.
          onFocus={syncHeightValue}
          onPointerDown={handleHeightPointerDown}
          // Keep focus and the caret in the content while dragging.
          onMouseDown={preventDefault}
          onKeyDown={handleHeightKeyDown}
        />
      )}
    </div>
  );
});
EditorView.displayName = "TextCrafterEditorView";

/**
 * Controlled rich-text editor. This outer component is intentionally tiny: it only syncs `value`
 * into the DOM and keeps the latest callbacks in a ref. The heavy UI lives in `EditorView`.
 */
const Editor: FC<EditorProps> = ({
  value,
  onChange,
  isServer = false,
  isEditable = true,
  editorClassName,
  toolbarClassName,
  placeholder,
  theme = "system",
  pasteMode = "clean",
  ariaLabel = "Rich text editor",
  ariaLabelledBy,
  resizable = false,
  height,
  minHeight,
  maxHeight,
  onResize,
  handleImageUpload,
  handleImageDelete,
}) => {
  const contentRef = useRef<HTMLDivElement>(null);
  /** Last HTML we emitted (or applied), to tell our own updates apart from external `value` changes. */
  const lastHtmlRef = useRef<string | undefined>(undefined);
  const latest = useRef<LatestProps>({ onChange, isServer, isEditable, handleImageUpload, handleImageDelete, pasteMode, onResize });

  useIsomorphicLayoutEffect(() => {
    latest.current = { onChange, isServer, isEditable, handleImageUpload, handleImageDelete, pasteMode, onResize };
  });

  // Sync external `value` into the DOM only when it differs from what we emitted (keeps the caret
  // stable). For the echo of our own onChange this is a single string comparison.
  useIsomorphicLayoutEffect(() => {
    const editor = contentRef.current;
    if (!editor || value === lastHtmlRef.current) return;
    const html = value ?? "";
    if (editor.innerHTML !== html) {
      editor.innerHTML = html;
      normalizeDeprecatedMarkup(editor); // upgrade legacy <font>/<strike> content
    }
    // Empty -> <p><br></p>, bare top-level text -> <p>. Not emitted: loading content isn't an edit.
    ensureBlockStructure(editor);
    lastHtmlRef.current = value;
    updateEmptyState(editor, editor.innerHTML);
  }, [value]);

  return (
    <EditorView
      contentRef={contentRef}
      lastHtmlRef={lastHtmlRef}
      latest={latest}
      isEditable={isEditable}
      editorClassName={editorClassName}
      toolbarClassName={toolbarClassName}
      placeholder={placeholder}
      theme={theme}
      ariaLabel={ariaLabel}
      ariaLabelledBy={ariaLabelledBy}
      resizable={resizable}
      height={height}
      minHeight={minHeight}
      maxHeight={maxHeight}
    />
  );
};
Editor.displayName = "TextCrafterEditor";

export default Editor;
