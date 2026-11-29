import { addColumn, addRow, createTableHTML, deleteTable, removeColumn, removeRow, resolveTableTarget } from "../../utils/table";

const setup = (html = createTableHTML(3, 2)) => {
  document.body.innerHTML = `<div id="a" contenteditable="true">${html}</div><div id="b" contenteditable="true">${html}</div>`;
  const root = document.getElementById("a") as HTMLElement;
  const other = document.getElementById("b") as HTMLElement;
  return { root, other, table: root.querySelector("table") as HTMLTableElement };
};

const caretIn = (node: Node) => {
  const range = document.createRange();
  range.selectNodeContents(node);
  range.collapse(true);
  return range;
};

describe("createTableHTML", () => {
  it("creates header + body rows without ids, followed by a paragraph", () => {
    const html = createTableHTML(3, 4);
    const root = document.createElement("div");
    root.innerHTML = html;
    const table = root.querySelector("table") as HTMLTableElement;
    expect(table.id).toBe("");
    expect(table.tHead?.rows[0].cells).toHaveLength(4);
    expect(table.tBodies[0].rows).toHaveLength(2);
    expect(root.lastElementChild?.tagName).toBe("P");
  });
});

describe("table commands", () => {
  it("only affects tables inside the given editor root", () => {
    const { root, other } = setup();
    addRow(root, null);
    expect(root.querySelector("table")!.rows).toHaveLength(4);
    expect(other.querySelector("table")!.rows).toHaveLength(3);
  });

  it("targets the table containing the caret", () => {
    const { root } = setup(createTableHTML(2, 2) + createTableHTML(2, 2));
    const [first, second] = Array.from(root.querySelectorAll("table"));
    addRow(root, caretIn(first.tBodies[0].rows[0].cells[0]));
    expect(first.rows).toHaveLength(3);
    expect(second.rows).toHaveLength(2);
  });

  it("falls back to the last table when the caret is outside any table", () => {
    const { root } = setup(createTableHTML(2, 2) + createTableHTML(2, 2));
    const target = resolveTableTarget(root, caretIn(root));
    expect(target?.table).toBe(root.querySelectorAll("table")[1]);
    expect(target?.cell).toBeNull();
  });

  it("adds a row below the current row", () => {
    const { root, table } = setup();
    const firstBodyRow = table.tBodies[0].rows[0];
    firstBodyRow.cells[0].textContent = "marker";
    addRow(root, caretIn(firstBodyRow.cells[0]));
    expect(table.tBodies[0].rows[0].cells[0].textContent).toBe("marker");
    expect(table.tBodies[0].rows[1].cells[0].textContent).toBe("");
    expect(table.tBodies[0].rows).toHaveLength(3);
  });

  it("adds the first body row when the caret is in the header", () => {
    const { root, table } = setup();
    table.tBodies[0].rows[0].cells[0].textContent = "old-first";
    addRow(root, caretIn(table.tHead!.rows[0].cells[0]));
    expect(table.tBodies[0].rows[1].cells[0].textContent).toBe("old-first");
  });

  it("removes the current body row but never the header", () => {
    const { root, table } = setup();
    const row = table.tBodies[0].rows[0];
    removeRow(root, caretIn(row.cells[0]));
    expect(table.contains(row)).toBe(false);
    removeRow(root, null);
    expect(table.tBodies[0].rows).toHaveLength(0);
    expect(removeRow(root, null)).toBe(false);
    expect(table.tHead!.rows).toHaveLength(1);
  });

  it("adds a column next to the current cell, with th in the header", () => {
    const { root, table } = setup();
    addColumn(root, caretIn(table.tBodies[0].rows[0].cells[0]));
    expect(table.tHead!.rows[0].cells).toHaveLength(3);
    expect(table.tHead!.rows[0].cells[1].tagName).toBe("TH");
    expect(table.tBodies[0].rows[0].cells).toHaveLength(3);
  });

  it("removes columns but keeps at least one", () => {
    const { root, table } = setup();
    expect(removeColumn(root, null)).toBe(true);
    expect(table.rows[0].cells).toHaveLength(1);
    expect(removeColumn(root, null)).toBe(false);
    expect(table.rows[0].cells).toHaveLength(1);
  });

  it("deletes the table together with its scroll wrapper", () => {
    const { root } = setup();
    deleteTable(root, null);
    expect(root.querySelector("table")).toBeNull();
    expect(root.querySelector(".table-wrapper")).toBeNull();
  });

  it("works with legacy tables (old id-based markup)", () => {
    const { root } = setup('<table id="editor-custom-table"><thead><tr><th>H</th></tr></thead><tbody><tr><td>A</td></tr></tbody></table>');
    expect(addRow(root, null)).toBe(true);
    expect(root.querySelector("table")!.rows).toHaveLength(3);
  });

  it("returns false when there is no table", () => {
    const root = document.createElement("div");
    expect(addRow(root, null)).toBe(false);
    expect(removeRow(root, null)).toBe(false);
    expect(addColumn(root, null)).toBe(false);
    expect(removeColumn(root, null)).toBe(false);
    expect(deleteTable(root, null)).toBe(false);
  });
});
