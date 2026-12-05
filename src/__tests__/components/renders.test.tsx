import React, { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ToolbarProps } from "../../components/Toolbar";

/**
 * The real Toolbar is wrapped in a plain (non-memo) component. Because it is a direct child of
 * EditorView, its render count equals the number of EditorView renders, and the captured props
 * show whether the real (memoized) Toolbar would receive new props.
 */
const toolbarRenders: ToolbarProps[] = [];
jest.mock("../../components/Toolbar", () => {
  const actual = jest.requireActual("../../components/Toolbar");
  const ReactActual = jest.requireActual("react");
  const CountingToolbar = (props: ToolbarProps) => {
    toolbarRenders.push(props);
    return ReactActual.createElement(actual.default, props);
  };
  return { __esModule: true, default: CountingToolbar };
});

// Imported after the mock is registered.
import Editor from "../../components/Editor";

const type = (editor: HTMLElement, text: string) => {
  for (const char of text) {
    editor.textContent = (editor.textContent ?? "") + char;
    fireEvent.input(editor, { inputType: "insertText" });
  }
};

beforeEach(() => {
  toolbarRenders.length = 0;
});

describe("render performance", () => {
  it("does not re-render the editor UI while typing, even with an inline onChange", () => {
    const parentRenders = { count: 0 };
    const Parent = () => {
      const [value, setValue] = useState("<p>start</p>");
      parentRenders.count++;
      // Inline arrow on purpose: a new onChange every render is the worst case for memoization.
      return <Editor value={value} onChange={(html) => setValue(html)} />;
    };
    render(<Parent />);
    const editor = screen.getByTestId("editor");
    expect(toolbarRenders).toHaveLength(1);

    type(editor, "hello world");

    expect(parentRenders.count).toBe(1 + "hello world".length); // the controlled parent updates
    expect(toolbarRenders).toHaveLength(1); // ...but EditorView/Toolbar never re-render
  });

  it("typing in one editor does not render another editor", () => {
    const Page = () => {
      const [a, setA] = useState("");
      const [b, setB] = useState("");
      return (
        <>
          <Editor value={a} onChange={setA} />
          <Editor value={b} onChange={setB} />
        </>
      );
    };
    render(<Page />);
    expect(toolbarRenders).toHaveLength(2);
    type(screen.getAllByTestId("editor")[0], "abc");
    expect(toolbarRenders).toHaveLength(2);
  });

  it("keeps Toolbar callbacks referentially stable across re-renders", () => {
    const { rerender } = render(<Editor value="" onChange={() => undefined} placeholder="one" />);
    rerender(<Editor value="" onChange={() => undefined} placeholder="two" />);
    expect(toolbarRenders).toHaveLength(2); // placeholder changed -> EditorView re-rendered
    const [first, second] = toolbarRenders;
    expect(second.onCommand).toBe(first.onCommand);
    expect(second.onInsertImageFromDevice).toBe(first.onInsertImageFromDevice);
    expect(second.onInsertImageFromURL).toBe(first.onInsertImageFromURL);
    expect(second.editorRef).toBe(first.editorRef);
  });

  it("uses the latest onChange without re-rendering", () => {
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = render(<Editor value="" onChange={first} />);
    rerender(<Editor value="" onChange={second} />);
    type(screen.getByTestId("editor"), "x");
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith("x");
    expect(toolbarRenders).toHaveLength(1);
  });

  it("does not render while dragging files over the editor", () => {
    const { container } = render(<Editor value="" onChange={() => undefined} />);
    const editor = screen.getByTestId("editor");
    const dataTransfer = { types: ["Files"], files: [] };
    act(() => {
      fireEvent.dragEnter(editor, { dataTransfer });
      fireEvent.dragOver(editor, { dataTransfer });
    });
    expect(container.querySelector(".tc-drop-overlay")).toHaveClass("tc-drop-overlay-visible");
    expect(toolbarRenders).toHaveLength(1);
  });

  it("does not render while resizing the editor height", () => {
    const onResize = jest.fn();
    const { container } = render(<Editor value="" onChange={() => undefined} resizable onResize={onResize} />);
    const pointer = (type: string, init: MouseEventInit) => new MouseEvent(type, { bubbles: true, ...init });
    const handle = container.querySelector(".tc-resize-handle")!;
    act(() => {
      fireEvent(handle, pointer("pointerdown", { clientY: 0 }));
      fireEvent(document, pointer("pointermove", { clientY: 40 }));
      fireEvent(document, pointer("pointermove", { clientY: 80 }));
      fireEvent(document, pointer("pointerup", {}));
    });
    expect(onResize).toHaveBeenCalledTimes(1);
    expect(toolbarRenders).toHaveLength(1);
  });

  it("skips the deprecated-markup scan for plain typing but runs it for paste", () => {
    const onChange = jest.fn();
    render(<Editor value="" onChange={onChange} />);
    const editor = screen.getByTestId("editor");
    const scan = jest.spyOn(editor, "querySelectorAll");

    editor.textContent = "a";
    fireEvent.input(editor, { inputType: "insertText" });
    expect(scan).not.toHaveBeenCalled();

    editor.innerHTML = '<font color="red">b</font>';
    fireEvent.input(editor, { inputType: "insertFromPaste" });
    expect(scan).toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith(expect.not.stringContaining("<font"));
  });
});
