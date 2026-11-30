/** Helpers for reading and restoring the DOM selection, always scoped to one editor root. */

export const getActiveRange = (): Range | null => {
  if (typeof window === "undefined") return null;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  return selection.getRangeAt(0);
};

export const isNodeInside = (root: Node | null | undefined, node: Node | null | undefined): boolean =>
  !!root && !!node && (root === node || root.contains(node));

/** The current selection range, but only if it lives inside `root`. */
export const getSelectionRangeIn = (root: HTMLElement | null | undefined): Range | null => {
  const range = getActiveRange();
  if (!range || !root) return null;
  return isNodeInside(root, range.commonAncestorContainer) ? range : null;
};

export const selectRange = (range: Range) => {
  const selection = window.getSelection();
  if (!selection) return;
  selection.removeAllRanges();
  selection.addRange(range);
};

export const placeCaretAfter = (node: Node): Range => {
  const range = document.createRange();
  range.setStartAfter(node);
  range.collapse(true);
  selectRange(range);
  return range;
};

export const placeCaretAtEnd = (root: HTMLElement): Range => {
  const range = document.createRange();
  range.selectNodeContents(root);
  range.collapse(false);
  selectRange(range);
  return range;
};

/**
 * Run a DOM mutation inside `root` without losing the caret. Moving a node (wrapping, unwrapping,
 * replacing a tag) resets any selection inside it to its old parent, so the boundaries are saved
 * and put back. `mutate` may return the elements it replaced (old -> new), so a boundary that sat
 * directly in a replaced element follows it. Nothing is restored when the selection was not in `root`.
 */
export const preserveSelection = (root: HTMLElement, mutate: () => Map<Node, Node> | void): void => {
  const selection = typeof window === "undefined" ? null : window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (!selection || !range || !isNodeInside(root, range.commonAncestorContainer)) {
    mutate();
    return;
  }
  const { startContainer, startOffset, endContainer, endOffset } = range;
  const replaced = mutate();
  const start = replaced?.get(startContainer) ?? startContainer;
  const end = replaced?.get(endContainer) ?? endContainer;
  if (!isNodeInside(root, start) || !isNodeInside(root, end)) return;

  const live = selection.rangeCount ? selection.getRangeAt(0) : null;
  if (
    live &&
    live.startContainer === start &&
    live.startOffset === startOffset &&
    live.endContainer === end &&
    live.endOffset === endOffset
  ) {
    return; // untouched: don't fire a needless selectionchange
  }
  try {
    const restored = document.createRange();
    restored.setStart(start, Math.min(startOffset, maxOffset(start)));
    restored.setEnd(end, Math.min(endOffset, maxOffset(end)));
    selectRange(restored);
  } catch {
    // Boundaries no longer valid: leave the browser's selection as is.
  }
};

const maxOffset = (node: Node) =>
  node.nodeType === Node.TEXT_NODE || node.nodeType === Node.COMMENT_NODE ? (node as CharacterData).length : node.childNodes.length;

export const toElement = (node: Node | null): Element | null => {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
};

type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

/** Collapsed range at viewport coordinates (used to drop images exactly where the pointer is). */
export const rangeFromPoint = (x: number, y: number): Range | null => {
  const doc = document as CaretDocument;
  if (typeof doc.caretPositionFromPoint === "function") {
    const position = doc.caretPositionFromPoint(x, y);
    if (position) {
      const range = document.createRange();
      range.setStart(position.offsetNode, position.offset);
      range.collapse(true);
      return range;
    }
  }
  if (typeof doc.caretRangeFromPoint === "function") {
    return doc.caretRangeFromPoint(x, y);
  }
  return null;
};
