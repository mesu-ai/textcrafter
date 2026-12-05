/**
 * Keeps the editor content block-structured: every top-level line is a block (<p>, heading, list,
 * table wrapper, ...), never a bare text node or inline element directly in the editor root.
 *
 * A contenteditable root that starts empty gets bare text for the first typed line, and Enter then
 * wraps only the *next* line: `Line one<p>Line two</p>`. The first line then spaces differently
 * and block commands (heading, quote, alignment, lists) act on it unpredictably.
 */
import { preserveSelection } from "./selection";

/** What an empty editor contains: one empty paragraph the caret can sit in. */
export const EMPTY_BLOCK_HTML = "<p><br></p>";

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "blockquote", "details", "dialog", "div", "dl", "fieldset", "figcaption", "figure",
  "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "main", "menu", "nav", "ol", "p",
  "pre", "section", "table", "ul",
]);

const isBlock = (node: Node) => node.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((node as Element).localName);

/** HTML whitespace only (not &nbsp;, which is visible). */
const isWhitespaceText = (node: Node) => node.nodeType === Node.TEXT_NODE && /^[ \t\n\r\f]*$/.test(node.nodeValue ?? "");

/** Nodes that may sit between blocks without being content (formatting whitespace, comments). */
const isIgnorable = (node: Node) => isWhitespaceText(node) || node.nodeType === Node.COMMENT_NODE;

/** Wrap one run of adjacent non-block nodes in a <p>; leading/trailing whitespace stays outside. */
const wrapRun = (run: Node[]) => {
  let first = 0;
  let last = run.length - 1;
  while (first <= last && isIgnorable(run[first])) first++;
  while (last >= first && isIgnorable(run[last])) last--;
  if (first > last) return false;
  const p = document.createElement("p");
  run[first].parentNode?.insertBefore(p, run[first]);
  for (let i = first; i <= last; i++) p.appendChild(run[i]);
  return true;
};

/** Wrap every run of top-level inline content of `root` in <p>. Only scans `root`'s children. */
export const wrapInlineRuns = (root: HTMLElement): boolean => {
  let changed = false;
  let run: Node[] = [];
  const flush = () => {
    if (run.length && wrapRun(run)) changed = true;
    run = [];
  };
  Array.from(root.childNodes).forEach((node) => {
    if (isBlock(node)) flush();
    else run.push(node);
  });
  flush();
  return changed;
};

/** True when `root` has nothing in it but whitespace or a lone <br> (what browsers leave after "delete all"). */
const isStructurallyEmpty = (root: HTMLElement) =>
  Array.from(root.childNodes).every((node) => isIgnorable(node) || node.nodeName === "BR");

/** True when `root` holds only the empty-paragraph placeholder. */
export const isEmptyPlaceholder = (root: HTMLElement) => {
  const only = root.childNodes.length === 1 ? root.firstChild : null;
  return (
    !!only &&
    only.nodeName === "P" &&
    (only.childNodes.length === 0 || (only.childNodes.length === 1 && only.firstChild?.nodeName === "BR"))
  );
};

/**
 * Full pass, for loaded content, commands and paste: top-level inline runs become paragraphs and
 * empty content becomes {@link EMPTY_BLOCK_HTML}. The caret is kept. Returns true if anything changed.
 */
export const ensureBlockStructure = (root: HTMLElement): boolean => {
  if (isStructurallyEmpty(root)) {
    if (isEmptyPlaceholder(root)) return false;
    const hadFocus = root.ownerDocument.activeElement === root;
    root.innerHTML = EMPTY_BLOCK_HTML;
    if (hadFocus) placeCaretIn(root.firstChild as HTMLElement);
    return true;
  }
  let changed = false;
  preserveSelection(root, () => {
    changed = wrapInlineRuns(root);
  });
  return changed;
};

const placeCaretIn = (block: HTMLElement) => {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.setStart(block, 0);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
};

/**
 * Per-keystroke check: looks only at the line holding the caret (walks up its ancestors, no
 * document queries). Wraps it when it is top-level inline content, e.g. the first character typed
 * into an editor the user emptied with select-all + delete.
 */
export const ensureBlockAtCaret = (root: HTMLElement, range: Range | null): boolean => {
  if (!range) return false;
  if (!root.firstChild || (root.childNodes.length === 1 && root.firstChild.nodeName === "BR")) {
    return ensureBlockStructure(root);
  }
  let top: Node | null = range.startContainer;
  if (top === root) return false;
  while (top && top.parentNode !== root) top = top.parentNode;
  if (!top || isBlock(top) || isIgnorable(top)) return false;
  let changed = false;
  preserveSelection(root, () => {
    changed = wrapInlineRuns(root);
  });
  return changed;
};
