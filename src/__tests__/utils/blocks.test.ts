import { EMPTY_BLOCK_HTML, ensureBlockAtCaret, ensureBlockStructure, isEmptyPlaceholder, wrapInlineRuns } from "../../utils/blocks";

const make = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
};

const caretAt = (node: Node, offset: number) => {
  const range = document.createRange();
  range.setStart(node, offset);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  return range;
};

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  document.body.innerHTML = "";
});

describe("wrapInlineRuns", () => {
  it("wraps each run of top-level inline content in a paragraph", () => {
    const root = make("Line one<p>Line two</p>tail <b>bold</b><ul><li>x</li></ul>");
    expect(wrapInlineRuns(root)).toBe(true);
    expect(root.innerHTML).toBe("<p>Line one</p><p>Line two</p><p>tail <b>bold</b></p><ul><li>x</li></ul>");
  });

  it("leaves formatting whitespace and comments between blocks alone", () => {
    const html = "<p>a</p>\n  <!-- c -->\n<h2>b</h2>";
    const root = make(html);
    expect(wrapInlineRuns(root)).toBe(false);
    expect(root.innerHTML).toBe(html);
  });

  it("keeps a visible non-breaking space and treats image containers and tables as blocks", () => {
    const root = make(' <div class="image-container"><img src="a.png"></div><table><tbody><tr><td>x</td></tr></tbody></table>');
    wrapInlineRuns(root);
    expect(root.innerHTML).toBe('<p>&nbsp;</p><div class="image-container"><img src="a.png"></div><table><tbody><tr><td>x</td></tr></tbody></table>');
  });
});

describe("ensureBlockStructure", () => {
  it.each(["", "  \n", "<br>"])("turns empty content %p into one empty paragraph", (html) => {
    const root = make(html);
    expect(ensureBlockStructure(root)).toBe(true);
    expect(root.innerHTML).toBe(EMPTY_BLOCK_HTML);
    expect(isEmptyPlaceholder(root)).toBe(true);
    expect(ensureBlockStructure(root)).toBe(false);
  });

  it("keeps the selection when wrapping", () => {
    const root = make("abc<p>d</p>");
    const text = root.firstChild!;
    caretAt(text, 2);
    ensureBlockStructure(root);
    const range = window.getSelection()!.getRangeAt(0);
    expect(range.startContainer).toBe(text);
    expect(range.startOffset).toBe(2);
    expect(text.parentNode).toBe(root.firstChild);
  });
});

describe("ensureBlockAtCaret", () => {
  it("does nothing while the caret is inside a block", () => {
    const root = make("<p>abc</p>tail");
    expect(ensureBlockAtCaret(root, caretAt(root.querySelector("p")!.firstChild!, 1))).toBe(false);
    expect(root.innerHTML).toBe("<p>abc</p>tail"); // no full scan on ordinary keystrokes
  });

  it("wraps top-level text at the caret", () => {
    const root = make("<p>a</p>typed");
    expect(ensureBlockAtCaret(root, caretAt(root.lastChild!, 5))).toBe(true);
    expect(root.innerHTML).toBe("<p>a</p><p>typed</p>");
  });

  it("restores the empty paragraph when everything was deleted", () => {
    const root = make("");
    root.setAttribute("contenteditable", "true");
    root.focus();
    expect(ensureBlockAtCaret(root, caretAt(root, 0))).toBe(true);
    expect(root.innerHTML).toBe(EMPTY_BLOCK_HTML);
  });

  it("ignores a missing selection", () => {
    expect(ensureBlockAtCaret(make("x"), null)).toBe(false);
  });
});
