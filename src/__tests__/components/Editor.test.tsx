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
    expect(lastHtml(onChange)).toBe("<s>old</s>");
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
    expect(lastHtml(onChange)).toBe("Hello <b>Word</b>");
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
    expect(lastHtml(onChange)).toBe("Big");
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
