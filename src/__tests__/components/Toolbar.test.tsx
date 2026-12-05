import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Toolbar from "../../components/Toolbar";
import { createTableHTML } from "../../utils/table";

describe("Toolbar", () => {
  const onCommand = jest.fn();

  beforeEach(() => jest.clearAllMocks());

  it("renders formatting buttons with accessible names", () => {
    render(<Toolbar onCommand={onCommand} />);
    for (const name of ["Bold", "Italic", "Underline", "Strikethrough", "Undo", "Redo", "Remove link", "Bulleted list"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("toolbar")).toHaveAttribute("aria-label", "Text formatting");
  });

  it("triggers commands on button click", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(onCommand).toHaveBeenCalledWith("bold", undefined);
  });

  it("keeps editor focus by preventing mousedown on buttons only", () => {
    render(<Toolbar onCommand={onCommand} />);
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Bold" }))).toBe(false);
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Font family" }))).toBe(false);
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "Block style" }))).toBe(false);
    expect(fireEvent.mouseDown(screen.getByLabelText("Text color"))).toBe(true);
  });

  it("applies font family and size from menus, closing them after each pick", () => {
    render(<Toolbar onCommand={onCommand} />);
    const font = screen.getByRole("button", { name: "Font family" });
    fireEvent.click(font);
    const arial = screen.getByRole("button", { name: "Arial" });
    expect(arial).toHaveStyle({ fontFamily: "Arial" });
    fireEvent.click(arial);
    expect(onCommand).toHaveBeenCalledWith("fontName", "Arial");
    expect(font).toHaveAttribute("aria-expanded", "false");

    // The same value can be applied again.
    fireEvent.click(font);
    fireEvent.click(screen.getByRole("button", { name: "Arial" }));
    expect(onCommand).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Font size" }));
    fireEvent.click(screen.getByRole("button", { name: /Large 24px/ }));
    expect(onCommand).toHaveBeenLastCalledWith("fontSize", "5");
  });

  it("applies block formats from the menu", () => {
    render(<Toolbar onCommand={onCommand} />);
    const block = screen.getByRole("button", { name: "Block style" });
    expect(block).toHaveTextContent("Normal Text");
    fireEvent.click(block);
    fireEvent.click(screen.getByRole("button", { name: "Heading 2" }));
    expect(onCommand).toHaveBeenCalledWith("formatBlock", "h2");
    expect(block).toHaveAttribute("aria-expanded", "false");
  });

  it("offers Small as 14px", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.click(screen.getByRole("button", { name: "Font size" }));
    fireEvent.click(screen.getByRole("button", { name: /Small 14px/ }));
    expect(onCommand).toHaveBeenCalledWith("fontSize", "2");
  });

  describe("menus follow the caret", () => {
    const placeCaret = (node: Node, offset: number) => {
      const range = document.createRange();
      range.setStart(node, offset);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      fireEvent(document, new Event("selectionchange"));
    };

    const renderWithEditor = (content: React.ReactNode) => {
      const editorRef = { current: null as HTMLElement | null };
      const view = render(
        <>
          <div ref={(el) => { editorRef.current = el; }} contentEditable suppressContentEditableWarning>
            {content}
          </div>
          <Toolbar onCommand={onCommand} editorRef={editorRef} />
        </>
      );
      return {
        ...view,
        font: screen.getByRole("button", { name: "Font family" }),
        size: screen.getByRole("button", { name: "Font size" }),
        block: screen.getByRole("button", { name: "Block style" }),
      };
    };

    it("shows the font, size and block at the caret and highlights them in the menus", async () => {
      const { container, font, size, block } = renderWithEditor(
        <>
          <h2><span style={{ fontFamily: '"Times New Roman", serif', fontSize: "24px" }}>big</span></h2>
          <p><span style={{ fontFamily: "Calibri", fontSize: "13px" }}>other</span></p>
        </>
      );

      placeCaret(container.querySelector("h2 span")!.firstChild!, 1);
      await waitFor(() => expect(font).toHaveTextContent("Times New Roman"));
      expect(size).toHaveTextContent("Large");
      expect(block).toHaveTextContent("Heading 2");

      fireEvent.click(size);
      expect(screen.getByRole("button", { name: /Large 24px/ })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: /Regular 16px/ })).toHaveAttribute("aria-pressed", "false");
      fireEvent.keyDown(document, { key: "Escape" });

      // Values that aren't in the menus are shown as they are.
      placeCaret(container.querySelector("p span")!.firstChild!, 1);
      await waitFor(() => expect(font).toHaveTextContent("Calibri"));
      expect(size).toHaveTextContent("13px");
      expect(block).toHaveTextContent("Normal Text");
    });

    it("shows a size picked at a collapsed caret until the caret moves", async () => {
      const { container, size } = renderWithEditor(
        <>
          <p>first</p>
          <p>second</p>
        </>
      );
      const [first, second] = Array.from(container.querySelectorAll("p"));

      placeCaret(first.firstChild!, 2);
      await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
      fireEvent.click(size);
      fireEvent.click(screen.getByRole("button", { name: /Large 24px/ }));
      expect(size).toHaveTextContent("Large");

      // Re-detection at the same caret (the browser keeps it as typing style) keeps the pick.
      placeCaret(first.firstChild!, 2);
      await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
      expect(size).toHaveTextContent("Large");

      placeCaret(second.firstChild!, 1);
      await waitFor(() => expect(size).not.toHaveTextContent("Large"));
    });

    it("drops a picked size from the label when the editor loses focus, but not for toolbar inputs", async () => {
      const { container, size } = renderWithEditor(<p>first</p>);
      const editable = container.querySelector<HTMLElement>("[contenteditable]")!;
      placeCaret(container.querySelector("p")!.firstChild!, 2);
      await act(() => new Promise((resolve) => setTimeout(resolve, 150)));
      const before = size.textContent;

      fireEvent.click(size);
      fireEvent.click(screen.getByRole("button", { name: /Huge 48px/ }));
      expect(size).toHaveTextContent("Huge");

      fireEvent.blur(editable, { relatedTarget: screen.getByLabelText("Text color") });
      expect(size).toHaveTextContent("Huge");

      fireEvent.blur(editable, { relatedTarget: null });
      expect(size).not.toHaveTextContent("Huge");
      expect(size.textContent).toBe(before);
    });

    it("opens a menu with the value at the caret right away, not after the detection delay", () => {
      const { container, size } = renderWithEditor(
        <p>
          plain <span style={{ fontSize: "24px" }}>large</span>
        </p>
      );
      placeCaret(container.querySelector("span")!.firstChild!, 1);
      // Opened immediately: the debounced detection hasn't run yet.
      fireEvent.click(size);
      expect(screen.getByRole("button", { name: /Large 24px/ })).toHaveClass("tc-active");
      expect(screen.getByRole("button", { name: /Regular 16px/ })).not.toHaveClass("tc-active");
    });
  });

  it("applies colors on change", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.change(screen.getByLabelText("Text color"), { target: { value: "#ff0000" } });
    expect(onCommand).toHaveBeenCalledWith("foreColor", "#ff0000");
    fireEvent.change(screen.getByLabelText("Highlight color"), { target: { value: "#00ff00" } });
    expect(onCommand).toHaveBeenCalledWith("hiliteColor", "#00ff00");
  });

  it("opens dropdowns on click (touch friendly) and closes on Escape / outside click", () => {
    render(<Toolbar onCommand={onCommand} />);
    const trigger = screen.getByRole("button", { name: "Table" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Insert Row" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Insert Row" })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("button", { name: "Insert Row" })).not.toBeInTheDocument();
  });

  it("creates a table from the grid", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    fireEvent.click(screen.getByRole("button", { name: "Insert 3 by 2 table" }));
    const [command, html] = onCommand.mock.calls[0];
    expect(command).toBe("insertHTML");
    expect(html).toContain("<table");
    expect(screen.queryByRole("button", { name: "Insert Row" })).not.toBeInTheDocument();
  });

  it("creates a table from the grid with the keyboard (one tab stop, arrows, Enter)", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    const cells = screen.getAllByRole("button", { name: /^Insert \d by \d table$/ });
    expect(cells.filter((cell) => cell.tabIndex === 0)).toEqual([screen.getByRole("button", { name: "Insert 1 by 1 table" })]);

    const first = screen.getByRole("button", { name: "Insert 1 by 1 table" });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    const target = screen.getByRole("button", { name: "Insert 2 by 2 table" });
    expect(target).toHaveFocus();
    expect(target.tabIndex).toBe(0);
    expect(first.tabIndex).toBe(-1);

    fireEvent.keyDown(target, { key: "Enter" });
    expect(onCommand).toHaveBeenCalledWith("insertHTML", createTableHTML(2, 2));
  });

  it("inserts the focused grid size even when the mouse highlights another cell", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    const focused = screen.getByRole("button", { name: "Insert 1 by 1 table" });
    focused.focus();
    fireEvent.keyDown(focused, { key: "ArrowDown" }); // focus 2 by 1
    fireEvent.mouseEnter(screen.getByRole("button", { name: "Insert 5 by 5 table" }));
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(onCommand).toHaveBeenCalledWith("insertHTML", createTableHTML(2, 1));
  });

  it("keeps keyboard focus inside the table grid at its edges", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    const first = screen.getByRole("button", { name: "Insert 1 by 1 table" });
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowUp" });
    fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(first).toHaveFocus();
    fireEvent.keyDown(first, { key: " " });
    expect(onCommand).toHaveBeenCalledWith("insertHTML", createTableHTML(1, 1));
  });

  it("routes table actions through onCommand", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    for (const [label, command] of [
      ["Insert Row", "addRow"],
      ["Delete Row", "removeRow"],
      ["Insert Column", "addColumn"],
      ["Delete Column", "removeColumn"],
      ["Delete Table", "deleteTable"],
    ]) {
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(onCommand).toHaveBeenLastCalledWith(command, undefined);
    }
    fireEvent.click(screen.getByRole("button", { name: "Horizontal Line" }));
    expect(onCommand).toHaveBeenLastCalledWith("insertHorizontalRule", undefined);
  });

  it("applies alignment from the dropdown", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.click(screen.getByRole("button", { name: "Text alignment" }));
    fireEvent.click(screen.getByRole("button", { name: "Align center" }));
    expect(onCommand).toHaveBeenCalledWith("justifyCenter", undefined);
  });

  it("passes uploaded files to onInsertImageFromDevice", () => {
    const onFile = jest.fn();
    render(<Toolbar onCommand={onCommand} onInsertImageFromDevice={onFile} />);
    fireEvent.click(screen.getByRole("button", { name: "Insert image" }));
    const file = new File(["x"], "x.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("Upload image"), { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });

  it("does nothing when disabled", () => {
    render(<Toolbar onCommand={onCommand} disabled />);
    fireEvent.click(screen.getByRole("button", { name: "Bold" }));
    expect(screen.getByRole("button", { name: "Font family" })).toBeDisabled();
    expect(onCommand).not.toHaveBeenCalled();
  });

  it("highlights active formats for a selection inside its editor only", async () => {
    const editorRef = { current: null as HTMLElement | null };
    const { container } = render(
      <>
        <div ref={(el) => { editorRef.current = el; }} contentEditable suppressContentEditableWarning>
          <p><b><u>bold</u></b></p>
          <ul><li>item</li></ul>
        </div>
        <Toolbar onCommand={onCommand} editorRef={editorRef} />
      </>
    );
    const boldText = container.querySelector("b")!.firstChild!;
    const range = document.createRange();
    range.setStart(boldText, 1);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    fireEvent(document, new Event("selectionchange"));

    const bold = screen.getByRole("button", { name: "Bold" });
    await screen.findByRole("button", { name: "Bold", pressed: true });
    expect(bold).toHaveClass("tc-active");
    expect(screen.getByRole("button", { name: "Underline" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Bulleted list" })).toHaveAttribute("aria-pressed", "false");
  });
});
