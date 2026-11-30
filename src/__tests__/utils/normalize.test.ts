import { ensureResponsiveImages, normalizeDeprecatedMarkup, stripTransparentBackgrounds } from "../../utils/normalize";

describe("stripTransparentBackgrounds", () => {
  it("removes Chrome's transparent backgrounds, unwraps bare spans, keeps real styles and the caret", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    root.innerHTML =
      '<p>a<b style="background-color: rgba(0, 0, 0, 0);">Bold</b>' +
      '<span style="background-color: rgba(0, 0, 0, 0);"> text</span>' +
      '<span style="background-color: transparent; color: red;">red</span>' +
      '<span style="background-color: rgb(255, 255, 0);">hl</span>' +
      '<a href="x" style="background-color: rgba(0, 0, 0, 0);">link</a></p>';
    const text = root.querySelectorAll("span")[0].firstChild as Text;
    const range = document.createRange();
    range.setStart(text, 3);
    range.collapse(true);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);

    stripTransparentBackgrounds(root);

    expect(root.innerHTML).toBe(
      '<p>a<b>Bold</b> text<span style="color: red;">red</span>' +
        '<span style="background-color: rgb(255, 255, 0);">hl</span><a href="x">link</a></p>'
    );
    const caret = getSelection()!.getRangeAt(0);
    expect(caret.startContainer).toBe(text);
    expect(caret.startOffset).toBe(3);
    root.remove();
  });
});

describe("ensureResponsiveImages", () => {
  it("restores max-width/height that Chrome's insertHTML strips, keeping explicit values", () => {
    const root = document.createElement("div");
    root.innerHTML =
      '<div class="image-container"><img src="a.png" style="width: 300px;"></div>' +
      '<div class="image-container"><img src="b.png" style="max-width: 50%; height: 120px;"></div>';
    ensureResponsiveImages(root);
    const [a, b] = Array.from(root.querySelectorAll("img"));
    expect(a.style.maxWidth).toBe("100%");
    expect(a.style.height).toBe("auto");
    expect(b.style.maxWidth).toBe("50%");
    expect(b.style.height).toBe("120px");
  });
});

const normalize = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  const changed = normalizeDeprecatedMarkup(root);
  return { html: root.innerHTML, changed };
};

describe("normalizeDeprecatedMarkup", () => {
  it("converts <font> attributes to a styled span", () => {
    const { html, changed } = normalize('<font face="Georgia" size="5" color="#ff0000">Hi <b>there</b></font>');
    expect(changed).toBe(true);
    expect(html).not.toContain("<font");
    expect(html).toContain("font-family: Georgia");
    expect(html).toContain("font-size: 24px");
    expect(html).toContain("color: rgb(255, 0, 0)");
    expect(html).toContain("Hi <b>there</b>");
  });

  it("unwraps attribute-less <font>", () => {
    expect(normalize("<p><font>plain</font></p>").html).toBe("<p>plain</p>");
  });

  it("handles nested <font> tags", () => {
    const { html } = normalize('<font color="red"><font size="1">x</font></font>');
    expect(html).not.toContain("<font");
    expect(html).toContain("font-size: 10px");
  });

  it("removes the editor-only 'selected' class that old versions saved into image markup", () => {
    const { html } = normalize('<div class="image-container selected" contenteditable="false"><img src="a.png"></div>');
    expect(html).toBe('<div class="image-container" contenteditable="false"><img src="a.png"></div>');
  });

  it("replaces <strike> with <s>", () => {
    expect(normalize("<strike>old</strike>").html).toBe("<s>old</s>");
  });

  it("maps keyword font sizes (Chrome styleWithCSS output) to px", () => {
    expect(normalize('<span style="font-size: x-large;">a</span>').html).toBe('<span style="font-size: 24px;">a</span>');
  });

  it("reports no change for clean markup", () => {
    expect(normalize("<p><strong>ok</strong></p>").changed).toBe(false);
  });
});
