import { getActiveRange, placeCaretAfter } from "./selection";

/**
 * Manually wrap the current selection in an element. Used only as a fallback when
 * `document.execCommand` is unavailable (it is not part of the undo stack).
 */
export const wrapSelection = (tag: keyof HTMLElementTagNameMap, attrs?: Record<string, string>) => {
  const range = getActiveRange();
  if (!range || range.collapsed) return;
  const fragment = range.extractContents();
  const el = document.createElement(tag);
  if (attrs) Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
  el.appendChild(fragment);
  range.insertNode(el);
  placeCaretAfter(el);
};
