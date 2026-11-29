import { customTable, tableCell, tableHeaderCell } from "./constant";
import { toElement } from "./selection";

export const TABLE_WRAPPER_CLASS = "table-wrapper";

const EMPTY_CELL = "<br>";

/** HTML for a new table. `rows` includes the header row. A trailing paragraph lets the user keep typing. */
export const createTableHTML = (rows: number, cols: number): string => {
  const header = Array.from({ length: cols }, () => `<th style="${tableHeaderCell}">${EMPTY_CELL}</th>`).join("");
  const bodyRow = `<tr>${Array.from({ length: cols }, () => `<td style="${tableCell}">${EMPTY_CELL}</td>`).join("")}</tr>`;
  const body = Array.from({ length: Math.max(rows - 1, 1) }, () => bodyRow).join("");

  return (
    `<div class="${TABLE_WRAPPER_CLASS}" style="overflow-x: auto; max-width: 100%;">` +
    `<table style="${customTable}"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>` +
    `</div><p><br></p>`
  );
};

interface TableTarget {
  table: HTMLTableElement;
  cell: HTMLTableCellElement | null;
}

/**
 * The table the user is working in: the one containing the caret, otherwise the last table in
 * this editor. Never looks outside `root`, so multiple editors on one page don't interfere.
 */
export const resolveTableTarget = (root: HTMLElement, range: Range | null): TableTarget | null => {
  const cell = toElement(range?.startContainer ?? null)?.closest<HTMLTableCellElement>("td, th") ?? null;
  if (cell && root.contains(cell)) {
    const table = cell.closest("table");
    if (table) return { table, cell };
  }
  const tables = root.querySelectorAll("table");
  const table = tables[tables.length - 1];
  return table ? { table, cell: null } : null;
};

const createCell = (tag: "td" | "th") => {
  const cell = document.createElement(tag);
  cell.innerHTML = EMPTY_CELL;
  cell.style.cssText = tag === "th" ? tableHeaderCell : tableCell;
  return cell;
};

/** Insert a row below the current row (or at the end of the body). */
export const addRow = (root: HTMLElement, range: Range | null): boolean => {
  const target = resolveTableTarget(root, range);
  if (!target) return false;
  const { table, cell } = target;

  const referenceRow = (cell?.parentElement as HTMLTableRowElement | null) ?? table.rows[table.rows.length - 1];
  const columnCount = referenceRow?.cells.length || 1;
  const tbody = table.tBodies[0] ?? table.createTBody();

  const newRow = document.createElement("tr");
  for (let i = 0; i < columnCount; i++) newRow.appendChild(createCell("td"));

  if (cell && referenceRow.parentElement === tbody) {
    referenceRow.after(newRow);
  } else if (cell) {
    tbody.insertBefore(newRow, tbody.firstChild); // caret in header: add first body row
  } else {
    tbody.appendChild(newRow);
  }
  return true;
};

/** Remove the current body row (or the last one). The header row is never removed. */
export const removeRow = (root: HTMLElement, range: Range | null): boolean => {
  const target = resolveTableTarget(root, range);
  if (!target) return false;
  const { table, cell } = target;
  if (table.rows.length <= 1) return false;

  const currentRow = cell?.parentElement as HTMLTableRowElement | undefined;
  const bodyRows: HTMLTableRowElement[] = [];
  Array.from(table.tBodies).forEach((tbody) => bodyRows.push(...Array.from(tbody.rows)));
  const row = currentRow && bodyRows.includes(currentRow) ? currentRow : bodyRows[bodyRows.length - 1];
  if (!row) return false;
  row.remove();
  return true;
};

/** Insert a column to the right of the current cell (or at the end). */
export const addColumn = (root: HTMLElement, range: Range | null): boolean => {
  const target = resolveTableTarget(root, range);
  if (!target) return false;
  const { table, cell } = target;

  Array.from(table.rows).forEach((row) => {
    const index = cell ? Math.min(cell.cellIndex + 1, row.cells.length) : row.cells.length;
    const isHeader = row.parentElement?.tagName === "THEAD";
    row.insertBefore(createCell(isHeader ? "th" : "td"), row.cells[index] ?? null);
  });
  return true;
};

/** Remove the current column (or the last one). At least one column always remains. */
export const removeColumn = (root: HTMLElement, range: Range | null): boolean => {
  const target = resolveTableTarget(root, range);
  if (!target) return false;
  const { table, cell } = target;
  let changed = false;

  Array.from(table.rows).forEach((row) => {
    if (row.cells.length <= 1) return;
    const index = cell ? Math.min(cell.cellIndex, row.cells.length - 1) : row.cells.length - 1;
    row.deleteCell(index);
    changed = true;
  });
  return changed;
};

export const deleteTable = (root: HTMLElement, range: Range | null): boolean => {
  const target = resolveTableTarget(root, range);
  if (!target) return false;
  const { table } = target;
  const wrapper = table.parentElement;
  if (wrapper && wrapper !== root && wrapper.tagName === "DIV" && wrapper.childElementCount === 1) {
    wrapper.remove();
  } else {
    table.remove();
  }
  return true;
};
