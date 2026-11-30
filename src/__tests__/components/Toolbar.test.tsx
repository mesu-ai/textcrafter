import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import Toolbar from "../../components/Toolbar";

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
    expect(fireEvent.mouseDown(screen.getByRole("combobox", { name: "Block style" }))).toBe(true);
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

  it("applies block formats", () => {
    render(<Toolbar onCommand={onCommand} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Block style" }), { target: { value: "h2" } });
    expect(onCommand).toHaveBeenCalledWith("formatBlock", "h2");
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
