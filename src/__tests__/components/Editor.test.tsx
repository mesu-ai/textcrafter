import React, { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Editor, { EditorProps } from "../../components/Editor";

const pngFile = (name = "photo.png") => new File(["png-bytes"], name, { type: "image/png" });
const fileTransfer = (files: File[]) => ({ files, types: ["Files"] });

const renderEditor = (props: Partial<EditorProps> = {}) => {
  const onChange = jest.fn();
  const utils = render(<Editor value="" onChange={onChange} {...props} />);
  const editor = screen.getByTestId("editor");
  return { ...utils, onChange, editor };
};

const lastHtml = (fn: jest.Mock) => fn.mock.calls[fn.mock.calls.length - 1]?.[0] as string;

const selectContents = (node: Node, collapseToEnd = false) => {
  const range = document.createRange();
  range.selectNodeContents(node);
  if (collapseToEnd) range.collapse(false);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
};

const mockRect = (el: Element, rect: Partial<DOMRect>) => {
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}), ...rect } as DOMRect);
};

afterEach(() => {
  window.getSelection()?.removeAllRanges();
  jest.restoreAllMocks();
});

describe("Editor: value and onChange", () => {
  it("renders initial content", () => {
    const { editor } = renderEditor({ value: "<p>Initial content</p>" });
    expect(editor.innerHTML).toBe("<p>Initial content</p>");
  });

  it("calls onChange when content changes", () => {
    const { editor, onChange } = renderEditor();
    editor.innerHTML = "<p>New content</p>";
    fireEvent.input(editor);
    expect(onChange).toHaveBeenCalledWith("<p>New content</p>");
  });

  it("does not emit duplicate changes", () => {
    const { editor, onChange } = renderEditor({ value: "<p>a</p>" });
    fireEvent.input(editor);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("applies external value changes but not echoes of its own output", () => {
    const Controlled = () => {
      const [value, setValue] = useState("<p>start</p>");
      return (
        <>
          <button onClick={() => setValue("<p>reset</p>")}>reset</button>
          <Editor value={value} onChange={setValue} />
        </>
      );
    };
    render(<Controlled />);
    const editor = screen.getByTestId("editor");
    const setter = jest.spyOn(editor, "innerHTML", "set");

    editor.textContent = "typed";
    fireEvent.input(editor);
    expect(setter).not.toHaveBeenCalled(); // caret stays where the user is typing

    fireEvent.click(screen.getByText("reset"));
    expect(editor.innerHTML).toBe("<p>reset</p>");
  });

  it("upgrades legacy <font> markup in the initial value", () => {
    const { editor } = renderEditor({ value: '<p><font color="#ff0000">red</font></p>' });
    expect(editor.innerHTML).not.toContain("<font");
    expect(editor.querySelector("span")?.style.color).toBe("rgb(255, 0, 0)");
  });

  it("normalizes deprecated markup that arrives through input (e.g. paste)", () => {
    const { editor, onChange } = renderEditor();
    editor.innerHTML = "<strike>old</strike>";
    fireEvent.input(editor);
    expect(lastHtml(onChange)).toBe("<p><s>old</s></p>");
  });

  it("follows the OS theme by default and can force light or dark", () => {
    const { container, rerender } = render(<Editor value="" onChange={jest.fn()} />);
    const root = container.querySelector(".textcrafter")!;
    const toolbar = screen.getByRole("toolbar");
    expect(root).not.toHaveAttribute("data-textcrafter-theme");
    expect(toolbar).not.toHaveAttribute("data-textcrafter-theme");

    rerender(<Editor value="" onChange={jest.fn()} theme="dark" />);
    expect(root).toHaveAttribute("data-textcrafter-theme", "dark");
    expect(toolbar).toHaveAttribute("data-textcrafter-theme", "dark");

    rerender(<Editor value="" onChange={jest.fn()} theme="light" />);
    expect(root).toHaveAttribute("data-textcrafter-theme", "light");
    expect(toolbar).toHaveAttribute("data-textcrafter-theme", "light");
  });

  it("shows the placeholder only while empty", () => {
    const { editor } = renderEditor({ placeholder: "Write something" });
    expect(editor).toHaveAttribute("data-placeholder", "Write something");
    expect(editor).toHaveAttribute("data-empty", "true");
    editor.innerHTML = "<p>text</p>";
    fireEvent.input(editor);
    expect(editor).toHaveAttribute("data-empty", "false");
  });
});

describe("Editor: block structure", () => {
  it("starts empty content as one empty paragraph, but reports it as empty", () => {
    const { editor, onChange } = renderEditor();
    expect(editor.innerHTML).toBe("<p><br></p>");
    expect(editor).toHaveAttribute("data-empty", "true");

    editor.querySelector("p")!.textContent = "x";
    fireEvent.input(editor, { inputType: "insertText" });
    expect(lastHtml(onChange)).toBe("<p>x</p>");

    // Deleting everything leaves the paragraph; forms must still see an empty value.
    editor.querySelector("p")!.innerHTML = "<br>";
    fireEvent.input(editor, { inputType: "deleteContentBackward" });
    expect(lastHtml(onChange)).toBe("");
  });

  it("wraps bare top-level text in loaded and incoming values", () => {
    const { editor, rerender } = renderEditor({ value: "Line one<p>Line two</p>" });
    expect(editor.innerHTML).toBe("<p>Line one</p><p>Line two</p>");
    rerender(<Editor value="plain <b>bold</b>" onChange={jest.fn()} />);
    expect(editor.innerHTML).toBe("<p>plain <b>bold</b></p>");
  });

  it("wraps the line being typed when it is top-level, keeping the caret", () => {
    const { editor, onChange } = renderEditor({ value: "<p>a</p>" });
    editor.innerHTML = "";
    const text = editor.appendChild(document.createTextNode("Line one"));
    const caret = document.createRange();
    caret.setStart(text, 4);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(caret);

    fireEvent.input(editor, { inputType: "insertText" });
    expect(lastHtml(onChange)).toBe("<p>Line one</p>");
    const range = window.getSelection()!.getRangeAt(0);
    expect(range.startContainer).toBe(text);
    expect(range.startOffset).toBe(4);
  });
});

describe("Editor: typing style at a collapsed caret", () => {
  const caretAtEnd = (node: Node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
  };

  const type = (editor: HTMLElement, data: string) => {
    const event = new InputEvent("beforeinput", { inputType: "insertText", data, bubbles: true, cancelable: true });
    editor.dispatchEvent(event);
    return event;
  };

  const pick = (menu: string, option: RegExp) => {
    fireEvent.click(screen.getByRole("button", { name: menu }));
    fireEvent.click(screen.getByRole("button", { name: option }));
  };

  it("types the picked size as a px span, never a <font>", () => {
    const execCommand = jest.fn(() => true);
    const { editor, onChange } = renderEditor({ value: "<p>plain line</p>" });
    caretAtEnd(editor.querySelector("p")!.firstChild!);
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    try {
      pick("Font size", /^Huge/);
      // Nothing to style yet: no execCommand (which would leave a <font size="7"> typing style).
      expect(execCommand).not.toHaveBeenCalledWith("fontSize", expect.anything(), expect.anything());
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }

    const event = type(editor, "a");
    expect(event.defaultPrevented).toBe(true);
    expect(lastHtml(onChange)).toBe('<p>plain line<span style="font-size: 48px;">a</span></p>');

    // The caret is inside the new span, so the next keystrokes continue in it.
    const caret = window.getSelection()!.getRangeAt(0);
    expect(caret.startContainer.parentElement).toBe(editor.querySelector("span"));
    expect(caret.startOffset).toBe(1);
  });

  it("uses the menu px values (Small is 14px) and combines font, size and colors", () => {
    const { editor, onChange } = renderEditor({ value: "<p>x</p>" });
    caretAtEnd(editor.querySelector("p")!.firstChild!);
    pick("Font size", /^Small/);
    pick("Font family", /^Georgia/);
    const color = screen.getByLabelText("Text color");
    fireEvent.change(color, { target: { value: "#ff0000" } });
    const highlight = screen.getByLabelText("Highlight color");
    fireEvent.change(highlight, { target: { value: "#ffff00" } });

    type(editor, "b");
    const span = editor.querySelector("span")!;
    expect(span.style.fontSize).toBe("14px");
    expect(span.style.fontFamily).toBe("Georgia");
    expect(span.style.color).toBe("rgb(255, 0, 0)");
    expect(span.style.backgroundColor).toBe("rgb(255, 255, 0)");
    expect(lastHtml(onChange)).not.toContain("<font");
  });

  it("drops the typing style when the caret moves or the editor loses focus", () => {
    const { editor } = renderEditor({ value: "<p>one</p><p>two</p>" });
    const [one, two] = Array.from(editor.querySelectorAll("p"));

    caretAtEnd(one.firstChild!);
    pick("Font size", /^Huge/);
    caretAtEnd(two.firstChild!);
    fireEvent(document, new Event("selectionchange"));
    expect(type(editor, "a").defaultPrevented).toBe(false);

    caretAtEnd(one.firstChild!);
    pick("Font size", /^Huge/);
    fireEvent.blur(editor, { relatedTarget: document.body });
    expect(type(editor, "a").defaultPrevented).toBe(false);
    expect(editor.querySelector("span")).toBeNull();
  });

  it("keeps the typing style while focus is in a toolbar control", () => {
    const { editor } = renderEditor({ value: "<p>one</p>" });
    caretAtEnd(editor.querySelector("p")!.firstChild!);
    pick("Font size", /^Large/);
    fireEvent.blur(editor, { relatedTarget: screen.getByLabelText("Text color") });
    expect(type(editor, "a").defaultPrevented).toBe(true);
    expect(editor.querySelector("span")?.style.fontSize).toBe("24px");
  });

  it("still styles a selection with the browser command and converts any <font> it leaves", () => {
    const { editor, onChange } = renderEditor({ value: "<p>word</p>" });
    selectContents(editor.querySelector("p")!.firstChild!);
    const execCommand = jest.fn((command: string) => {
      if (command !== "fontSize") return true;
      const p = editor.querySelector("p")!;
      p.innerHTML = '<font size="2">word</font>';
      return true;
    });
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    try {
      pick("Font size", /^Small/);
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }
    expect(execCommand).toHaveBeenCalledWith("fontSize", false, "2");
    expect(lastHtml(onChange)).toBe('<p><span style="font-size: 14px;">word</span></p>');
  });

  it("converts a <font> the browser's typing style puts around the caret while typing", () => {
    const { editor, onChange } = renderEditor({ value: "<p>a</p>" });
    editor.querySelector("p")!.innerHTML = 'a<font color="#ff0000">b</font>';
    const typed = editor.querySelector("font")!.firstChild!;
    caretAtEnd(typed);
    fireEvent.input(editor, { inputType: "insertText" });
    expect(lastHtml(onChange)).toBe('<p>a<span style="color: rgb(255, 0, 0);">b</span></p>');
    const caret = window.getSelection()!.getRangeAt(0);
    expect(caret.startContainer).toBe(typed); // caret kept in the moved text node
    expect(caret.startOffset).toBe(1);
  });
});

describe("Editor: multiple instances on one page", () => {
  const renderTwo = () => {
    const first = jest.fn();
    const second = jest.fn();
    render(
      <>
        <Editor value="" onChange={first} />
        <Editor value="" onChange={second} />
      </>
    );
    const [editorA, editorB] = screen.getAllByTestId("editor");
    return { first, second, editorA, editorB };
  };

  it("inserts a dropped image into the editor it was dropped on", async () => {
    const { first, second, editorB } = renderTwo();
    fireEvent.drop(editorB, { dataTransfer: fileTransfer([pngFile()]) });

    await waitFor(() => expect(second).toHaveBeenCalled());
    expect(lastHtml(second)).toContain('<img src="data:image/png;base64,');
    expect(lastHtml(second)).toContain('alt="photo"');
    expect(first).not.toHaveBeenCalled();
  });

  it("shows the drop overlay only on the hovered editor", () => {
    const { container } = render(
      <>
        <Editor value="" onChange={jest.fn()} />
        <Editor value="" onChange={jest.fn()} />
      </>
    );
    const [overlayA, overlayB] = Array.from(container.querySelectorAll(".tc-drop-overlay"));
    const [, editorB] = screen.getAllByTestId("editor");

    fireEvent.dragEnter(editorB, { dataTransfer: fileTransfer([pngFile()]) });
    expect(overlayB).toHaveClass("tc-drop-overlay-visible");
    expect(overlayA).not.toHaveClass("tc-drop-overlay-visible");

    fireEvent.dragLeave(editorB, { dataTransfer: fileTransfer([pngFile()]) });
    expect(overlayB).not.toHaveClass("tc-drop-overlay-visible");
  });

  it("does not share ids between instances", () => {
    const { container } = render(
      <>
        <Editor value="" onChange={jest.fn()} />
        <Editor value="" onChange={jest.fn()} />
      </>
    );
    const ids = Array.from(container.querySelectorAll("[id]")).map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
    container.querySelectorAll("label[for]").forEach((label) => expect(label.getAttribute("for")).toBe(""));
  });

  it("table commands from one toolbar only change that editor", () => {
    const first = jest.fn();
    const second = jest.fn();
    const table = '<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>A</td></tr></tbody></table>';
    render(
      <>
        <Editor value={table} onChange={first} />
        <Editor value={table} onChange={second} />
      </>
    );
    const toolbars = screen.getAllByRole("toolbar");
    fireEvent.click(within(toolbars[1]).getByRole("button", { name: "Table" }));
    fireEvent.click(within(toolbars[1]).getByRole("button", { name: "Insert Row" }));

    expect(first).not.toHaveBeenCalled();
    expect((lastHtml(second).match(/<tr>/g) ?? []).length).toBe(3);
  });
});

describe("Editor: images", () => {
  it("uploads to the server when isServer is set", async () => {
    const upload = jest.fn().mockResolvedValue("https://cdn.example.com/a.png");
    const { editor, onChange } = renderEditor({ isServer: true, handleImageUpload: upload });
    fireEvent.drop(editor, { dataTransfer: fileTransfer([pngFile()]) });

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(upload).toHaveBeenCalledWith(expect.any(File));
    expect(lastHtml(onChange)).toContain('src="https://cdn.example.com/a.png"');
  });

  it("inserts all dropped images, skipping non-images", async () => {
    const { editor, onChange } = renderEditor();
    const text = new File(["hello"], "notes.txt", { type: "text/plain" });
    fireEvent.drop(editor, { dataTransfer: fileTransfer([pngFile("a.png"), text, pngFile("b.png")]) });

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect((lastHtml(onChange).match(/<img /g) ?? []).length).toBe(2);
  });

  it("handles upload failures without crashing", async () => {
    const error = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const upload = jest.fn().mockRejectedValue(new Error("network"));
    const { editor, onChange } = renderEditor({ isServer: true, handleImageUpload: upload });
    fireEvent.drop(editor, { dataTransfer: fileTransfer([pngFile()]) });

    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not insert unsafe image sources returned by the upload handler", async () => {
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    const upload = jest.fn().mockResolvedValue("javascript:alert(1)");
    const { editor, onChange } = renderEditor({ isServer: true, handleImageUpload: upload });
    fireEvent.drop(editor, { dataTransfer: fileTransfer([pngFile()]) });
    await act(async () => undefined);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("leaves non-file drags (moving text) to the browser", () => {
    const { editor } = renderEditor();
    const notPrevented = fireEvent.dragOver(editor, { dataTransfer: { types: ["text/plain"], files: [] } });
    expect(notPrevented).toBe(true);
  });

  it("pastes images from the clipboard", async () => {
    const { editor, onChange } = renderEditor();
    fireEvent.paste(editor, { clipboardData: { files: [pngFile()], types: ["Files"] } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(lastHtml(onChange)).toContain("<img ");
  });

  const clipboard = (data: Record<string, string>, files: File[] = []) => ({
    files,
    types: [...Object.keys(data), ...(files.length ? ["Files"] : [])],
    getData: (type: string) => data[type] ?? "",
  });

  it("pastes Office content as cleaned text, not as the picture Office also puts on the clipboard", () => {
    const { editor, onChange } = renderEditor();
    selectContents(editor, true);
    fireEvent.paste(editor, {
      clipboardData: clipboard(
        { "text/html": '<p class=MsoNormal style="font-family:Calibri;font-size:11pt">Hello <b>Word</b><o:p></o:p></p>', "text/plain": "Hello Word" },
        [pngFile()]
      ),
    });
    expect(lastHtml(onChange)).toBe("<p>Hello <b>Word</b></p>");
  });

  it("cleans pasted HTML so it looks like typed content (clean mode is the default)", () => {
    const { editor, onChange } = renderEditor({ value: "<p>start</p>" });
    selectContents(editor.querySelector("p")!, true);
    fireEvent.paste(editor, {
      clipboardData: clipboard({
        "text/html": '<h2 style="font-family:Arial;color:#000000">Title</h2><p><span style="color:#000;font-size:11pt">Body</span></p>',
        "text/plain": "Title\nBody",
      }),
    });
    const html = lastHtml(onChange);
    expect(html).toContain("<h2>Title</h2>");
    expect(html).toContain("<p>Body</p>");
    expect(html).not.toMatch(/font|color|11pt/);
  });

  it("pastes text only in plain mode", () => {
    const { editor, onChange } = renderEditor({ pasteMode: "plain" });
    selectContents(editor, true);
    fireEvent.paste(editor, { clipboardData: clipboard({ "text/html": "<h1><b>Big</b></h1>", "text/plain": "Big" }) });
    expect(lastHtml(onChange)).toBe("<p>Big</p>");
  });

  it("turns multi-line plain text into paragraphs", () => {
    const { editor, onChange } = renderEditor();
    selectContents(editor, true);
    fireEvent.paste(editor, { clipboardData: clipboard({ "text/plain": "one\ntwo <b>" }) });
    expect(lastHtml(onChange)).toBe("<p>one</p><p>two &lt;b&gt;</p>");
  });

  it("inserts images from a URL and rejects javascript: URLs", () => {
    const { onChange } = renderEditor();
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    const input = screen.getByRole("textbox", { name: "Image URL" });

    fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    const retry = screen.getByRole("textbox", { name: "Image URL" });
    fireEvent.change(retry, { target: { value: 'https://x.y/a.png"onerror="alert(1)' } });
    fireEvent.click(screen.getByRole("button", { name: "Insert image from URL" }));
    const html = lastHtml(onChange);
    expect(html).toContain("&quot;onerror=&quot;");
    expect(html).not.toContain('"onerror="');
  });

  const imageValue = '<div class="image-container" contenteditable="false"><img src="https://x.y/a.png" alt="a"></div>';

  it("selects an image on click without leaking the selected class into onChange", () => {
    const { editor, onChange } = renderEditor({ value: imageValue });
    const container = editor.querySelector(".image-container")!;
    mockRect(container, { width: 300, height: 200 });

    fireEvent.click(container, { clientX: 20, clientY: 150 });
    expect(container).toHaveClass("tc-selected");

    editor.appendChild(document.createTextNode("more"));
    fireEvent.input(editor);
    expect(lastHtml(onChange)).not.toContain("selected");
  });

  it("deletes an image via its remove badge and notifies the server", () => {
    const remove = jest.fn().mockResolvedValue(undefined);
    const { editor, onChange } = renderEditor({ value: imageValue, isServer: true, handleImageDelete: remove });
    const container = editor.querySelector(".image-container")!;
    mockRect(container, { width: 300, height: 200 });

    fireEvent.click(container, { clientX: 280, clientY: 10 });
    expect(editor.querySelector("img")).toBeNull();
    expect(remove).toHaveBeenCalledWith("https://x.y/a.png");
    expect(lastHtml(onChange)).toBe("");
  });

  it("deletes a selected image with the keyboard", () => {
    const { editor } = renderEditor({ value: imageValue });
    const container = editor.querySelector(".image-container")!;
    mockRect(container, { width: 300, height: 200 });
    fireEvent.click(container, { clientX: 20, clientY: 150 });
    fireEvent.keyDown(editor, { key: "Backspace" });
    expect(editor.querySelector("img")).toBeNull();
  });

  it("resizes a selected image from the corner handle, keeping the aspect ratio", () => {
    const { editor, onChange } = renderEditor({ value: imageValue });
    const container = editor.querySelector(".image-container")!;
    const img = editor.querySelector("img")!;
    mockRect(container, { width: 300, height: 200 });
    mockRect(img, { width: 300, height: 200 });
    fireEvent.click(container, { clientX: 20, clientY: 150 });

    // jsdom has no PointerEvent; a MouseEvent with the pointer type carries clientX/Y and React handles it.
    const pointer = (type: string, init: MouseEventInit) => new MouseEvent(type, { bubbles: true, ...init });
    fireEvent(container, pointer("pointerdown", { clientX: 295, clientY: 195 }));
    fireEvent(document, pointer("pointermove", { clientX: 395 }));
    fireEvent(document, pointer("pointerup", {}));

    expect(img.style.width).toBe("400px");
    expect(img.style.height).toBe("auto");
    expect(lastHtml(onChange)).toContain("width: 400px");
  });
});

describe("Editor: accessible name", () => {
  it("names the writing area by default", () => {
    renderEditor();
    expect(screen.getByRole("textbox", { name: "Rich text editor" })).toHaveAttribute("contenteditable", "true");
  });

  it("uses ariaLabel, or ariaLabelledBy pointing at the app's own label", () => {
    const { rerender } = renderEditor({ ariaLabel: "Message" });
    expect(screen.getByRole("textbox", { name: "Message" })).toBeInTheDocument();

    rerender(
      <>
        <span id="body-label">Post body</span>
        <Editor value="" onChange={() => undefined} ariaLabel="Message" ariaLabelledBy="body-label" />
      </>
    );
    const editor = screen.getByRole("textbox", { name: "Post body" });
    expect(editor).not.toHaveAttribute("aria-label");
  });
});

describe("Editor: resizable height", () => {
  // jsdom has no PointerEvent; a MouseEvent with the pointer type carries clientX/Y and React handles it.
  const pointer = (type: string, init: MouseEventInit) => new MouseEvent(type, { bubbles: true, ...init });

  it("is off by default: no handle and no inline size on the content", () => {
    const { container, editor } = renderEditor();
    expect(container.querySelector(".tc-resize-handle")).toBeNull();
    expect(container.querySelector(".textcrafter")).not.toHaveClass("tc-resizable");
    expect(editor.getAttribute("style")).toBeNull();
  });

  it("starts at 300px with a 150px minimum, or at the given sizes", () => {
    const { editor, rerender } = renderEditor({ resizable: true });
    expect(editor.style.height).toBe("300px");
    expect(editor.style.minHeight).toBe("150px");
    expect(editor.style.maxHeight).toBe("");

    rerender(<Editor value="" onChange={() => undefined} resizable height="50vh" minHeight={200} maxHeight={600} />);
    expect(editor.style.height).toBe("50vh");
    expect(editor.style.minHeight).toBe("200px");
    expect(editor.style.maxHeight).toBe("600px");
  });

  it("resizes by dragging the handle, clamped to min/max, and reports the height", () => {
    const onResize = jest.fn();
    const { container, editor } = renderEditor({ resizable: true, maxHeight: 500, onResize });
    const handle = container.querySelector(".tc-resize-handle")!;
    mockRect(editor, { height: 300 });

    fireEvent(handle, pointer("pointerdown", { clientY: 100 }));
    fireEvent(document, pointer("pointermove", { clientY: 160 }));
    fireEvent(document, pointer("pointerup", {}));
    expect(editor.style.height).toBe("360px");
    expect(onResize).toHaveBeenLastCalledWith(360);

    fireEvent(handle, pointer("pointerdown", { clientY: 100 }));
    fireEvent(document, pointer("pointermove", { clientY: 900 }));
    fireEvent(document, pointer("pointerup", {}));
    expect(editor.style.height).toBe("500px"); // maxHeight

    fireEvent(handle, pointer("pointerdown", { clientY: 100 }));
    fireEvent(document, pointer("pointermove", { clientY: -900 }));
    fireEvent(document, pointer("pointerup", {}));
    expect(editor.style.height).toBe("150px"); // default minHeight
  });

  it("does not report a resize for a click without movement", () => {
    const onResize = jest.fn();
    const { container } = renderEditor({ resizable: true, onResize });
    const handle = container.querySelector(".tc-resize-handle")!;
    fireEvent(handle, pointer("pointerdown", { clientY: 100 }));
    fireEvent(document, pointer("pointerup", {}));
    expect(onResize).not.toHaveBeenCalled();
  });

  it("resizes with the arrow keys (Shift for larger steps)", () => {
    const onResize = jest.fn();
    const { editor } = renderEditor({ resizable: true, onResize });
    const handle = screen.getByRole("separator", { name: "Resize editor" });
    mockRect(editor, { height: 300 });

    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(editor.style.height).toBe("310px");
    fireEvent.keyDown(handle, { key: "ArrowUp", shiftKey: true });
    expect(editor.style.height).toBe("250px");
    expect(onResize).toHaveBeenLastCalledWith(250);
  });

  it("ignores drags with a button other than the primary one", () => {
    const onResize = jest.fn();
    const { container, editor } = renderEditor({ resizable: true, onResize });
    const handle = container.querySelector(".tc-resize-handle")!;
    mockRect(editor, { height: 300 });
    fireEvent(handle, pointer("pointerdown", { clientY: 100, button: 2 }));
    fireEvent(document, pointer("pointermove", { clientY: 200 }));
    fireEvent(document, pointer("pointerup", {}));
    expect(editor.style.height).toBe("300px");
    expect(onResize).not.toHaveBeenCalled();
  });

  it("follows the pointer inside a scaled container (transform or zoom on an ancestor)", () => {
    const onResize = jest.fn();
    const { container, editor } = renderEditor({ resizable: true, onResize });
    const handle = container.querySelector(".tc-resize-handle")!;
    // 300 CSS px drawn at half size: 150 screen px.
    Object.defineProperty(editor, "offsetHeight", { configurable: true, value: 300 });
    mockRect(editor, { height: 150 });

    fireEvent(handle, pointer("pointerdown", { clientY: 100 }));
    fireEvent(document, pointer("pointermove", { clientY: 150 })); // +50 screen px = +100 CSS px
    fireEvent(document, pointer("pointerup", {}));
    expect(editor.style.height).toBe("400px");
    expect(onResize).toHaveBeenLastCalledWith(400);

    // Keys step in CSS px from the layout height, not the on-screen one.
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(editor.style.height).toBe("310px");
  });

  it("exposes the height as the separator's value and supports Home/End", () => {
    const onResize = jest.fn();
    const { editor } = renderEditor({ resizable: true, maxHeight: 500, onResize });
    const handle = screen.getByRole("separator", { name: "Resize editor" });
    expect(handle).toHaveAttribute("aria-valuemin", "150");
    expect(handle).toHaveAttribute("aria-valuemax", "500");

    mockRect(editor, { height: 300 });
    fireEvent.focus(handle); // refreshes from the rendered height
    expect(handle).toHaveAttribute("aria-valuenow", "300");
    expect(handle).toHaveAttribute("aria-valuetext", "300 pixels");

    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(handle).toHaveAttribute("aria-valuenow", "310");
    fireEvent.keyDown(handle, { key: "End" });
    expect(editor.style.height).toBe("500px");
    expect(handle).toHaveAttribute("aria-valuenow", "500");
    fireEvent.keyDown(handle, { key: "Home" });
    expect(editor.style.height).toBe("150px");
    expect(onResize.mock.calls).toEqual([[310], [500], [150]]);
  });

  it("End does nothing without a maxHeight", () => {
    const onResize = jest.fn();
    const { editor } = renderEditor({ resizable: true, onResize });
    const handle = screen.getByRole("separator", { name: "Resize editor" });
    expect(handle).not.toHaveAttribute("aria-valuemax");
    fireEvent.keyDown(handle, { key: "End" });
    expect(editor.style.height).toBe("300px");
    expect(onResize).not.toHaveBeenCalled();
  });

  it("updates the separator's value while dragging", () => {
    const { container, editor } = renderEditor({ resizable: true });
    const handle = container.querySelector(".tc-resize-handle")!;
    mockRect(editor, { height: 300 });
    fireEvent(handle, pointer("pointerdown", { clientY: 0 }));
    fireEvent(document, pointer("pointermove", { clientY: 25 }));
    fireEvent(document, pointer("pointerup", {}));
    expect(handle).toHaveAttribute("aria-valuenow", "325");
  });

  it("keeps a dragged height when the editor re-renders for another prop", () => {
    const { container, editor, rerender } = renderEditor({ resizable: true, placeholder: "one" });
    mockRect(editor, { height: 300 });
    const handle = container.querySelector(".tc-resize-handle")!;
    fireEvent(handle, pointer("pointerdown", { clientY: 0 }));
    fireEvent(document, pointer("pointermove", { clientY: 100 }));
    fireEvent(document, pointer("pointerup", {}));

    rerender(<Editor value="" onChange={() => undefined} resizable placeholder="two" />);
    expect(editor.style.height).toBe("400px");
  });

  it("never puts the height into the emitted HTML", () => {
    const { editor, onChange } = renderEditor({ resizable: true });
    editor.innerHTML = "<p>text</p>";
    fireEvent.input(editor);
    expect(lastHtml(onChange)).toBe("<p>text</p>");
  });

  it("turning resizable off removes the inline sizes", () => {
    const { editor, rerender } = renderEditor({ resizable: true });
    rerender(<Editor value="" onChange={() => undefined} />);
    expect(editor.style.height).toBe("");
    expect(editor.style.minHeight).toBe("");
  });
});

describe("Editor: commands", () => {
  it("creates safe links from the selection", () => {
    const { editor, onChange } = renderEditor({ value: "<p>hello</p>" });
    selectContents(editor.querySelector("p")!.firstChild!);

    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    expect(screen.getByText(/Linking: hello/)).toBeInTheDocument();
    const input = screen.getByRole("textbox", { name: "Link URL" });
    fireEvent.change(input, { target: { value: "example.com" } });
    fireEvent.keyDown(input, { key: "Enter" });

    const anchor = editor.querySelector("a")!;
    expect(anchor).toHaveAttribute("href", "https://example.com");
    expect(anchor).toHaveAttribute("rel", "noopener noreferrer");
    expect(anchor).toHaveTextContent("hello");
    expect(lastHtml(onChange)).toContain("<a ");
  });

  it("inserts the URL as link text when nothing is selected", () => {
    const { editor } = renderEditor({ value: "<p>x</p>" });
    selectContents(editor.querySelector("p")!, true);
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    const input = screen.getByRole("textbox", { name: "Link URL" });
    fireEvent.change(input, { target: { value: "https://a.b" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply link" }));
    expect(editor.querySelector("a")).toHaveTextContent("https://a.b");
  });

  it("edits an existing link instead of nesting a new one", () => {
    const { editor } = renderEditor({ value: '<p><a href="https://old.example">site</a></p>' });
    selectContents(editor.querySelector("a")!.firstChild!, true);
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    const input = screen.getByRole("textbox", { name: "Link URL" });
    expect(input).toHaveValue("https://old.example");
    fireEvent.change(input, { target: { value: "https://new.example" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(editor.querySelectorAll("a")).toHaveLength(1);
    expect(editor.querySelector("a")).toHaveAttribute("href", "https://new.example");
  });

  it("rejects javascript: links", () => {
    const { editor } = renderEditor({ value: "<p>hello</p>" });
    selectContents(editor.querySelector("p")!.firstChild!);
    fireEvent.click(screen.getByRole("button", { name: "Insert link" }));
    const input = screen.getByRole("textbox", { name: "Link URL" });
    fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(editor.querySelector("a")).toBeNull();
  });

  it("inserts a table at the caret and edits it from the toolbar", () => {
    const { editor, onChange } = renderEditor({ value: "<p>before</p>" });
    selectContents(editor.querySelector("p")!, true);

    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    fireEvent.click(screen.getByRole("button", { name: "Insert 2 by 3 table" }));
    const table = editor.querySelector("table")!;
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0].cells).toHaveLength(3);
    expect(editor.textContent).toContain("before");

    selectContents(table.tBodies[0].rows[0].cells[0], true);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    fireEvent.click(screen.getByRole("button", { name: "Insert Column" }));
    expect(table.rows[0].cells).toHaveLength(4);
    expect(lastHtml(onChange)).toContain("<table");
  });

  it("inserts symbols as text", () => {
    const { editor, onChange } = renderEditor({ value: "<p>a</p>" });
    selectContents(editor.querySelector("p")!, true);
    fireEvent.click(screen.getByRole("button", { name: "Symbols" }));
    fireEvent.click(screen.getByRole("button", { name: "Insert ©" }));
    expect(lastHtml(onChange)).toContain("©");
  });

  it("is read-only when isEditable is false", () => {
    const { editor, onChange } = renderEditor({ value: "<p>a</p>", isEditable: false });
    expect(editor).toHaveAttribute("contenteditable", "false");
    expect(screen.getByRole("toolbar")).toHaveClass("tc-toolbar-disabled");
    expect(screen.getByRole("button", { name: "Bold" })).toBeDisabled();
    fireEvent.drop(editor, { dataTransfer: fileTransfer([pngFile()]) });
    expect(onChange).not.toHaveBeenCalled();
  });
});
