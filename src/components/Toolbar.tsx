import React, { CSSProperties, FC, KeyboardEvent, MouseEvent, ReactNode, memo, useCallback, useEffect, useRef, useState } from "react";
import "../styles/editor.css";
import AlignLeftIcon from "../assets/icons/AlignLeftIcon";
import AlignCenterIcon from "../assets/icons/AlignCenterIcon";
import AlignRightIcon from "../assets/icons/AlignRightIcon";
import AlignJustifyIcon from "../assets/icons/AlignJustifyIcon";
import ListBulletIcon from "../assets/icons/ListBulletIcon";
import ListNumberIcon from "../assets/icons/ListNumberIcon";
import LinkAddIcon from "../assets/icons/LinkAddIcon";
import LinkRemoveIcon from "../assets/icons/LinkRemoveIcon";
import InsertImageIcon from "../assets/icons/InsertImageIcon";
import UndoIcon from "../assets/icons/UndoIcon";
import RedoIcon from "../assets/icons/RedoIcon";
import TableIcon from "../assets/icons/TableIcon";
import ClearFormatIcon from "../assets/icons/ClearFormatIcon";
import FolderIcon from "../assets/icons/FolderIcon";
import AttachIcon from "../assets/icons/AttachIcon";
import Dropdown from "./Dropdown";
import { createTableHTML } from "../utils/table";
import { getActiveRange, getSelectionRangeIn, toElement } from "../utils/selection";
import { debounce } from "../utils/debounce";
import { useIsomorphicLayoutEffect } from "../utils/useIsomorphicLayoutEffect";
import { FONT_SIZE_MAP } from "../utils/normalize";

export interface ToolbarProps {
  toolbarClassName?: string;
  onCommand: (command: string, value?: string) => void;
  onInsertImageFromDevice?: (file: File) => void;
  onInsertImageFromURL?: (url: string) => void;
  /**
   * The editable element this toolbar controls. Scopes active-format detection so several
   * editors on one page don't affect each other. `Editor` passes this automatically.
   */
  editorRef?: { readonly current: HTMLElement | null };
  /** Disables every control (used when the editor is read-only). */
  disabled?: boolean;
  /** "system" (default) follows the OS; "light"/"dark" force a theme. `Editor` passes its own `theme`. */
  theme?: EditorTheme;
}

export type EditorTheme = "system" | "light" | "dark";

type Run = (command: string, value?: string) => void;
type ActiveFormats = Record<string, boolean | string>;

interface MenuOption {
  value: string;
  text: string;
  /** Muted text on the right of the option, e.g. the px size. */
  hint?: string;
  /** Preview style for the option itself (hoisted, so it is the same object on every render). */
  style?: CSSProperties;
}

const FONT_FAMILIES: ReadonlyArray<MenuOption> = ["Arial", "Courier New", "Georgia", "Tahoma", "Times New Roman", "Verdana"].map((font) => ({
  value: font,
  text: font,
  style: { fontFamily: font },
}));

const FONT_SIZES: ReadonlyArray<MenuOption> = (
  [
    ["1", "Tiny"],
    ["2", "Small"],
    ["3", "Regular"],
    ["4", "Medium"],
    ["5", "Large"],
    ["6", "Extra Large"],
    ["7", "Huge"],
  ] as const
).map(([value, text]) => ({ value, text, hint: FONT_SIZE_MAP[value] }));

const BLOCK_FORMATS: ReadonlyArray<MenuOption> = [
  { value: "p", text: "Normal Text" },
  { value: "h1", text: "Heading 1", style: { fontSize: 18, fontWeight: 700 } },
  { value: "h2", text: "Heading 2", style: { fontSize: 16, fontWeight: 700 } },
  { value: "h3", text: "Heading 3", style: { fontWeight: 700 } },
  { value: "blockquote", text: "Blockquote", style: { fontStyle: "italic" } },
  { value: "pre", text: "Code Block", style: { fontFamily: "monospace" } },
];

/** What a menu trigger shows for the value at the caret, and which option to highlight. */
interface MenuValue {
  value: string;
  display: string;
}

const describe = (option: MenuOption | undefined, fallback: string): MenuValue =>
  option ? { value: option.value, display: option.text } : { value: "", display: fallback };

/** A font that isn't in the menu (e.g. pasted "Calibri") is shown by its own name. */
const describeFont = (family: string) => describe(FONT_FAMILIES.find((o) => o.value.toLowerCase() === family.toLowerCase()), family);
/** A size that isn't in the menu is shown in px. */
const describeSize = (px: string) => describe(FONT_SIZES.find((o) => o.hint === px), px);
const describeBlock = (tag: string) => describe(BLOCK_FORMATS.find((o) => o.value === tag), "");

/** First family of a computed font-family list, without quotes: `"Times New Roman", serif` -> `Times New Roman`. */
const firstFamily = (fontFamily: string) => (fontFamily.split(",")[0] ?? "").trim().replace(/^["']|["']$/g, "");

const SYMBOLS = ["©", "€", "™", "❝", "❞", "✓", "😊", "👍", "🎉"];

const TABLE_ACTIONS = [
  ["addRow", "Insert Row"],
  ["removeRow", "Delete Row"],
  ["addColumn", "Insert Column"],
  ["removeColumn", "Delete Column"],
  ["deleteTable", "Delete Table"],
] as const;

// Hoisted so memoized children receive the same element/object on every render.
const ICONS = {
  alignLeft: <AlignLeftIcon className="tc-icon" />,
  alignCenter: <AlignCenterIcon className="tc-icon" />,
  alignRight: <AlignRightIcon className="tc-icon" />,
  alignJustify: <AlignJustifyIcon className="tc-icon" />,
  bullet: <ListBulletIcon className="tc-icon" />,
  number: <ListNumberIcon className="tc-icon" />,
  link: <LinkAddIcon className="tc-icon" />,
  unlink: <LinkRemoveIcon className="tc-icon" />,
  image: <InsertImageIcon className="tc-icon" />,
  undo: <UndoIcon className="tc-icon" />,
  redo: <RedoIcon className="tc-icon" />,
  table: <TableIcon className="tc-icon" />,
  clear: <ClearFormatIcon className="tc-icon" />,
  folder: <FolderIcon className="tc-icon" />,
  attach: <AttachIcon className="tc-icon" />,
};

const ALIGNMENTS = [
  ["justifyLeft", "Align left", ICONS.alignLeft],
  ["justifyCenter", "Align center", ICONS.alignCenter],
  ["justifyRight", "Align right", ICONS.alignRight],
  ["justifyFull", "Justify", ICONS.alignJustify],
] as const;

const STYLES: Record<string, CSSProperties> = {
  bold: { fontWeight: 700 },
  italic: { fontStyle: "italic" },
  underline: { textDecoration: "underline" },
  strike: { textDecoration: "line-through" },
};

const TABLE_GRID_SIZE = 8;
const PENDING_HIGHLIGHT = "textcrafter-pending-selection";

/** Keep the selection visible while focus is in the link input (CSS Custom Highlight API, no DOM mutation). */
const setPendingHighlight = (range: Range | null) => {
  const w = window as unknown as {
    CSS?: { highlights?: Map<string, unknown> };
    Highlight?: new (range: Range) => unknown;
  };
  const highlights = w.CSS?.highlights;
  if (!highlights || typeof w.Highlight !== "function") return;
  if (range && !range.collapsed) highlights.set(PENDING_HIGHLIGHT, new w.Highlight(range.cloneRange()));
  else highlights.delete(PENDING_HIGHLIGHT);
};

const clearPendingHighlight = () => setPendingHighlight(null);

const sameFormats = (a: ActiveFormats, b: ActiveFormats) => {
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((key) => a[key] === b[key]);
};

const onEnter = (action: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key === "Enter") {
    event.preventDefault();
    action();
  }
};

// ---------------------------------------------------------------------------
// Small memoized building blocks. Each only re-renders when its own props change.
// ---------------------------------------------------------------------------

interface ToolButtonProps {
  command: string;
  label: string;
  onRun: Run;
  active?: boolean;
  /** Toggle buttons expose aria-pressed. */
  toggle?: boolean;
  disabled?: boolean;
  style?: CSSProperties;
  children: ReactNode;
}

const ToolButton = memo(function ToolButton({ command, label, onRun, active, toggle, disabled, style, children }: ToolButtonProps) {
  return (
    <button
      type="button"
      onClick={() => onRun(command)}
      className={active ? "tc-active" : undefined}
      aria-pressed={toggle ? !!active : undefined}
      aria-label={label}
      title={label}
      style={style}
      disabled={disabled}
    >
      {children}
    </button>
  );
});
ToolButton.displayName = "TextCrafterToolButton";

interface MenuSelectProps {
  className: string;
  label: string;
  placeholder: string;
  command: string;
  options: ReadonlyArray<MenuOption>;
  onRun: Run;
  /** Value of the option at the caret; highlighted in the menu. */
  value?: string;
  /** Trigger text for the value at the caret; the placeholder is shown when empty. */
  display?: string;
  /** Runs before the menu renders (used to bring `value` up to date with the caret). */
  onOpen?: () => void;
  disabled?: boolean;
}

/**
 * Action menu: a Dropdown whose options are buttons. Picking one applies the command and closes
 * the menu, so the same value can be applied again. Unlike a native <select>, the trigger and
 * the options are buttons, so mousedown is prevented and the editor keeps focus and selection.
 * Like the alignment control, the trigger follows the caret (`display`, `value`).
 */
const MenuSelect = memo(function MenuSelect({ className, label, placeholder, command, options, onRun, value, display, onOpen, disabled }: MenuSelectProps) {
  const trigger = <span className="tc-menu-label">{display || placeholder}</span>;
  const renderMenu = useCallback(
    (close: () => void) => (
      <div className="tc-menu">
        {options.map(({ value: optionValue, text, hint, style }) => {
          const current = optionValue === value;
          return (
            <button
              key={optionValue}
              type="button"
              style={style}
              aria-pressed={current}
              className={current ? "tc-active" : undefined}
              onClick={() => {
                onRun(command, optionValue);
                close();
              }}
            >
              <span>{text}</span>
              {hint && <span className="tc-menu-hint">{hint}</span>}
            </button>
          );
        })}
      </div>
    ),
    [command, onRun, options, value]
  );

  return (
    <Dropdown className={`tc-dropdown-menu ${className}`} title={label} label={trigger} disabled={disabled} onOpen={onOpen}>
      {renderMenu}
    </Dropdown>
  );
});
MenuSelect.displayName = "TextCrafterMenuSelect";

interface ColorPickerProps {
  letter: string;
  label: string;
  command: string;
  initialColor: string;
  onRun: Run;
  disabled?: boolean;
}

/**
 * Local state, so dragging inside the native picker re-renders only this control.
 * The command is applied on the native `change` event (picker closed): one pick = one undo step.
 */
const ColorPicker = memo(function ColorPicker({ letter, label, command, initialColor, onRun, disabled }: ColorPickerProps) {
  const [color, setColor] = useState(initialColor);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const onChange = () => onRun(command, input.value);
    input.addEventListener("change", onChange);
    return () => input.removeEventListener("change", onChange);
  }, [command, onRun]);

  return (
    <label className="tc-color-picker" title={label}>
      <span aria-hidden="true">{letter}</span>
      <input ref={inputRef} type="color" aria-label={label} value={color} disabled={disabled} onChange={(e) => setColor(e.target.value)} />
    </label>
  );
});
ColorPicker.displayName = "TextCrafterColorPicker";

/** Arrow key -> [row, col] step in the table size grid. */
const GRID_MOVES: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
const clampGrid = (value: number) => Math.min(TABLE_GRID_SIZE - 1, Math.max(0, value));

const TableSelector: FC<{ onTableCreate: (rows: number, cols: number) => void }> = ({ onTableCreate }) => {
  const [hovered, setHovered] = useState({ row: 0, col: 0 });
  const gridRef = useRef<HTMLDivElement>(null);
  const highlight = (row: number, col: number) => setHovered((prev) => (prev.row === row && prev.col === col ? prev : { row, col }));

  // Keyboard: the grid is one tab stop (the highlighted cell, roving tabindex). The arrow keys move
  // the highlight and focus, Enter/Space inserts. Both act on the *focused* cell, not the highlight,
  // which the mouse can move elsewhere meanwhile.
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const cells = gridRef.current?.querySelectorAll<HTMLElement>(".tc-grid-cell");
    const index = cells ? Array.prototype.indexOf.call(cells, event.target) : -1;
    if (!cells || index < 0) return;
    const focusedRow = Math.floor(index / TABLE_GRID_SIZE);
    const focusedCol = index % TABLE_GRID_SIZE;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onTableCreate(focusedRow + 1, focusedCol + 1);
      return;
    }
    const move = GRID_MOVES[event.key];
    if (!move) return;
    event.preventDefault();
    const row = clampGrid(focusedRow + move[0]);
    const col = clampGrid(focusedCol + move[1]);
    highlight(row, col);
    cells[row * TABLE_GRID_SIZE + col]?.focus();
  };

  return (
    <div ref={gridRef} className="tc-grid" role="group" aria-label="Table size" onKeyDown={handleKeyDown}>
      {Array.from({ length: TABLE_GRID_SIZE }, (_, row) => (
        <div key={row} className="tc-grid-row">
          {Array.from({ length: TABLE_GRID_SIZE }, (_, col) => (
            <div
              key={col}
              role="button"
              tabIndex={row === hovered.row && col === hovered.col ? 0 : -1}
              aria-label={`Insert ${row + 1} by ${col + 1} table`}
              className={`tc-grid-cell${row <= hovered.row && col <= hovered.col ? " tc-grid-cell-on" : ""}`}
              onMouseEnter={() => highlight(row, col)}
              onFocus={() => highlight(row, col)}
              // Use the clicked cell itself, so tapping works on touch devices that have no hover.
              onClick={() => onTableCreate(row + 1, col + 1)}
            />
          ))}
        </div>
      ))}
      <div className="tc-grid-label">
        {hovered.row + 1} x {hovered.col + 1}
      </div>
    </div>
  );
};
TableSelector.displayName = "TextCrafterTableSelector";

/** Owns the URL input state: typing re-renders only this panel. */
const LinkPanel: FC<{ selectedText: string; initialURL: string; onSubmit: (url: string) => void }> = ({ selectedText, initialURL, onSubmit }) => {
  const [url, setURL] = useState(initialURL);
  const submit = () => {
    if (url.trim()) onSubmit(url.trim());
  };

  return (
    <div className="tc-link-panel">
      {selectedText && (
        <div className="tc-link-selection">Linking: {selectedText.length > 20 ? `${selectedText.substring(0, 20)}...` : selectedText}</div>
      )}
      <div className="tc-url-field">
        <input
          type="url"
          placeholder="https://example.com"
          aria-label="Link URL"
          value={url}
          data-autofocus
          onChange={(e) => setURL(e.target.value)}
          onKeyDown={onEnter(submit)}
        />
        <button type="button" className="tc-url-submit" aria-label="Apply link" title="Apply link" onClick={submit}>
          {ICONS.attach}
        </button>
      </div>
    </div>
  );
};
LinkPanel.displayName = "TextCrafterLinkPanel";

/** Owns the image URL input state: typing re-renders only this panel. */
const ImagePanel: FC<{ onFile: (file: File) => void; onURL: (url: string) => void }> = ({ onFile, onURL }) => {
  const [url, setURL] = useState("");
  const submit = () => {
    if (url.trim()) onURL(url.trim());
  };

  return (
    <div className="tc-image-panel">
      {/* The input is nested in its label, so no shared id is needed (ids broke multiple editors). */}
      <label className="tc-file-button" title="Browse files">
        {ICONS.folder}
        <input
          accept="image/*"
          type="file"
          aria-label="Upload image"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = "";
          }}
        />
      </label>
      <div className="tc-url-field">
        <input type="url" placeholder="Image URL" aria-label="Image URL" value={url} onChange={(e) => setURL(e.target.value)} onKeyDown={onEnter(submit)} />
        <button type="button" className="tc-url-submit" aria-label="Insert image from URL" title="Insert image from URL" onClick={submit}>
          {ICONS.attach}
        </button>
      </div>
    </div>
  );
};
ImagePanel.displayName = "TextCrafterImagePanel";

// ---------------------------------------------------------------------------

const Toolbar: FC<ToolbarProps> = ({
  onCommand,
  toolbarClassName,
  onInsertImageFromDevice,
  onInsertImageFromURL,
  editorRef,
  disabled = false,
  theme = "system",
}) => {
  const [activeFormats, setActiveFormats] = useState<ActiveFormats>({});
  /** Filled when the link panel opens; read once by LinkPanel on mount (a ref, so opening doesn't re-render the toolbar). */
  const linkContextRef = useRef({ selectedText: "", initialURL: "" });

  // Latest props, so every callback below can stay referentially stable.
  const latest = useRef({ onCommand, onInsertImageFromDevice, onInsertImageFromURL, disabled });
  useIsomorphicLayoutEffect(() => {
    latest.current = { onCommand, onInsertImageFromDevice, onInsertImageFromURL, disabled };
  });

  /** The editable root that owns `node`, if this toolbar controls it. */
  const getEditorRoot = useCallback(
    (node: Node | null): HTMLElement | null => {
      const element = toElement(node);
      if (!element) return null;
      const root = editorRef ? editorRef.current : element.closest<HTMLElement>('[contenteditable="true"]');
      return root && root.contains(element) ? root : null;
    },
    [editorRef]
  );

  /**
   * A font picked at a collapsed caret becomes the browser's typing style: the DOM only changes
   * once the user types, so detection can't see it. Remember it while the caret stays put.
   */
  const typingStyleRef = useRef<{ node: Node; offset: number; formats: ActiveFormats } | null>(null);

  const run = useCallback<Run>(
    (command, value) => {
      if (latest.current.disabled) return;
      latest.current.onCommand(command, value);

      const key = command === "fontName" ? "fontFamily" : command === "fontSize" ? "fontSize" : null;
      if (!key || !value) return;
      const range = getActiveRange();
      if (!range?.collapsed || !getEditorRoot(range.startContainer)) return;
      const { startContainer: node, startOffset: offset } = range;
      const pending = typingStyleRef.current;
      const formats: ActiveFormats = pending && pending.node === node && pending.offset === offset ? pending.formats : {};
      formats[key] = key === "fontSize" ? FONT_SIZE_MAP[value] ?? "" : value;
      typingStyleRef.current = { node, offset, formats };
      setActiveFormats((prev) => ({ ...prev, ...formats }));
    },
    [getEditorRoot]
  );

  const toolbarRef = useRef<HTMLDivElement>(null);
  /** Formats at the caret without the pending typing style (what the label falls back to). */
  const caretFormatsRef = useRef<ActiveFormats>({});
  /** Runs format detection now instead of after the debounce. */
  const detectNowRef = useRef<() => void>(() => undefined);

  /**
   * A menu opened right after the caret moved would otherwise render with the previous caret's
   * value and update ~100 ms later, so the previously active option visibly changes in place.
   */
  const syncBeforeMenuOpens = useCallback(() => detectNowRef.current(), []);

  useEffect(() => {
    const detectFormatting = () => {
      const range = getActiveRange();
      if (!range) return;
      const element = toElement(range.startContainer);
      const root = getEditorRoot(element);
      if (!element || !root) return; // selection belongs to another editor (or none)

      const has = (selector: string) => {
        const match = element.closest(selector);
        return !!match && root.contains(match);
      };
      const style = window.getComputedStyle(element);
      const align = style.textAlign === "start" ? "left" : style.textAlign === "end" ? "right" : style.textAlign;
      const block = element.closest("h1, h2, h3, h4, h5, h6, blockquote, pre, p");
      const size = Number.parseFloat(style.fontSize);

      const next: ActiveFormats = {
        fontFamily: firstFamily(style.fontFamily),
        fontSize: Number.isFinite(size) ? `${Math.round(size)}px` : "",
        bold: has("b, strong") || Number(style.fontWeight) >= 600 || style.fontWeight === "bold",
        italic: has("i, em") || style.fontStyle === "italic",
        underline: has('u, [style*="underline"]'),
        strikeThrough: has('s, strike, del, [style*="line-through"]'),
        justifyLeft: align === "left",
        justifyCenter: align === "center",
        justifyRight: align === "right",
        justifyFull: align === "justify",
        insertUnorderedList: has("ul"),
        insertOrderedList: has("ol"),
        link: has("a[href]"),
        block: block && root.contains(block) ? block.tagName.toLowerCase() : "p",
      };

      caretFormatsRef.current = { ...next };
      const pending = typingStyleRef.current;
      if (pending) {
        if (range.collapsed && range.startContainer === pending.node && range.startOffset === pending.offset) Object.assign(next, pending.formats);
        else typingStyleRef.current = null;
      }

      // Same values -> keep the previous object -> React bails out, no re-render.
      setActiveFormats((prev) => (sameFormats(prev, next) ? prev : next));
    };

    const onSelectionChange = debounce(detectFormatting, 100);
    detectNowRef.current = () => {
      onSelectionChange.cancel();
      detectFormatting();
    };

    // The editor (and this toolbar) lost focus: the typing style is gone (the editor drops it too),
    // so the labels go back to the formats at the caret.
    const onFocusOut = (event: FocusEvent) => {
      if (!typingStyleRef.current || !getEditorRoot(event.target as Node)) return;
      const next = event.relatedTarget as Node | null;
      if (next && (toolbarRef.current?.contains(next) || getEditorRoot(next))) return;
      typingStyleRef.current = null;
      const caret = caretFormatsRef.current;
      setActiveFormats((prev) => (sameFormats(prev, caret) ? prev : caret));
      // The last detection may predate the latest keystrokes (it is debounced). Focus moves before
      // the selection does, so the caret is usually still in the editor here: read it again.
      detectNowRef.current();
    };

    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      onSelectionChange.cancel();
      detectNowRef.current = () => undefined;
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [getEditorRoot]);

  /** Keep focus (and therefore the selection) in the editor when toolbar buttons are pressed. */
  const handleMouseDown = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target as HTMLElement).closest("input, select, textarea, label")) event.preventDefault();
  }, []);

  const openLinkPanel = useCallback(() => {
    const root = editorRef?.current ?? getEditorRoot(getActiveRange()?.startContainer ?? null);
    const range = getSelectionRangeIn(root);
    const existing = toElement(range?.startContainer ?? null)?.closest("a[href]");
    linkContextRef.current = {
      selectedText: range?.toString() ?? "",
      initialURL: existing && root?.contains(existing) ? existing.getAttribute("href") ?? "" : "",
    };
    setPendingHighlight(range);
  }, [editorRef, getEditorRoot]);

  // Stable render-props for dropdowns whose content doesn't depend on toolbar state.
  const renderTablePanel = useCallback(
    (close: () => void) => (
      <div className="tc-table-panel">
        <TableSelector
          onTableCreate={(rows, cols) => {
            run("insertHTML", createTableHTML(rows, cols));
            close();
          }}
        />
        <div className="tc-table-actions">
          {TABLE_ACTIONS.map(([command, label]) => (
            <button key={command} type="button" onClick={() => run(command)}>
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              run("insertHorizontalRule");
              close();
            }}
          >
            Horizontal Line
          </button>
        </div>
      </div>
    ),
    [run]
  );

  const renderLinkPanel = useCallback(
    (close: () => void) => (
      <LinkPanel
        {...linkContextRef.current}
        onSubmit={(url) => {
          run("createLink", url);
          close();
        }}
      />
    ),
    [run]
  );

  const renderImagePanel = useCallback(
    (close: () => void) => (
      <ImagePanel
        onFile={(file) => {
          const { onInsertImageFromDevice: onFile, disabled: isDisabled } = latest.current;
          if (onFile && !isDisabled) {
            onFile(file);
            close();
          }
        }}
        onURL={(url) => {
          const { onInsertImageFromURL: onURL, disabled: isDisabled } = latest.current;
          if (onURL && !isDisabled) {
            onURL(url);
            close();
          }
        }}
      />
    ),
    []
  );

  const renderSymbolPanel = useCallback(
    (close: () => void) => (
      <div className="tc-symbols">
        {SYMBOLS.map((symbol) => (
          <button
            key={symbol}
            type="button"
            aria-label={`Insert ${symbol}`}
            onClick={() => {
              run("insertText", symbol);
              close();
            }}
          >
            {symbol}
          </button>
        ))}
      </div>
    ),
    [run]
  );

  // Depends on activeFormats, so it is recreated only when formats actually change.
  const renderAlignmentPanel = useCallback(
    (close: () => void) => (
      <div className="tc-align-options">
        {ALIGNMENTS.map(([command, label, icon]) => (
          <button
            key={command}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={!!activeFormats[command]}
            className={activeFormats[command] ? "tc-active" : undefined}
            onClick={() => {
              run(command);
              close();
            }}
          >
            {icon}
          </button>
        ))}
      </div>
    ),
    [activeFormats, run]
  );

  const alignIcon = activeFormats.justifyCenter
    ? ICONS.alignCenter
    : activeFormats.justifyRight
      ? ICONS.alignRight
      : activeFormats.justifyFull
        ? ICONS.alignJustify
        : ICONS.alignLeft;

  const f = activeFormats;
  const font = describeFont(typeof f.fontFamily === "string" ? f.fontFamily : "");
  const size = describeSize(typeof f.fontSize === "string" ? f.fontSize : "");
  const block = describeBlock(typeof f.block === "string" ? f.block : "p");

  return (
    <div
      ref={toolbarRef}
      className={`tc-toolbar ${toolbarClassName ?? "tc-toolbar-frame"}${disabled ? " tc-toolbar-disabled" : ""}`}
      role="toolbar"
      aria-label="Text formatting"
      aria-disabled={disabled}
      data-textcrafter-theme={theme === "system" ? undefined : theme}
      onMouseDown={handleMouseDown}
    >
      <div className="tc-group tc-group-font">
        <MenuSelect
          className="tc-dropdown-font-family"
          label="Font family"
          placeholder="Font Family"
          command="fontName"
          options={FONT_FAMILIES}
          onRun={run}
          value={font.value}
          display={font.display}
          onOpen={syncBeforeMenuOpens}
          disabled={disabled}
        />
        <MenuSelect
          className="tc-dropdown-font-size"
          label="Font size"
          placeholder="Font Size"
          command="fontSize"
          options={FONT_SIZES}
          onRun={run}
          value={size.value}
          display={size.display}
          onOpen={syncBeforeMenuOpens}
          disabled={disabled}
        />
      </div>

      <div className="tc-group tc-group-format">
        <ToolButton command="bold" label="Bold" toggle active={!!f.bold} onRun={run} disabled={disabled} style={STYLES.bold}>
          B
        </ToolButton>
        <ToolButton command="italic" label="Italic" toggle active={!!f.italic} onRun={run} disabled={disabled} style={STYLES.italic}>
          I
        </ToolButton>
        <ToolButton command="underline" label="Underline" toggle active={!!f.underline} onRun={run} disabled={disabled} style={STYLES.underline}>
          U
        </ToolButton>
        <ToolButton command="strikeThrough" label="Strikethrough" toggle active={!!f.strikeThrough} onRun={run} disabled={disabled} style={STYLES.strike}>
          abc
        </ToolButton>
        <ToolButton command="removeFormat" label="Clear formatting" onRun={run} disabled={disabled}>
          {ICONS.clear}
        </ToolButton>
      </div>

      <div className="tc-group tc-group-color">
        <ColorPicker letter="A" label="Text color" command="foreColor" initialColor="#000000" onRun={run} disabled={disabled} />
        <ColorPicker letter="H" label="Highlight color" command="hiliteColor" initialColor="#ffff00" onRun={run} disabled={disabled} />
      </div>

      <div className="tc-group tc-group-align">
        <Dropdown
          className="tc-dropdown-align"
          title="Text alignment"
          label={alignIcon}
          active={!!(f.justifyCenter || f.justifyRight || f.justifyFull)}
          disabled={disabled}
        >
          {renderAlignmentPanel}
        </Dropdown>
      </div>

      <div className="tc-group tc-group-list">
        <ToolButton command="insertUnorderedList" label="Bulleted list" toggle active={!!f.insertUnorderedList} onRun={run} disabled={disabled}>
          {ICONS.bullet}
        </ToolButton>
        <ToolButton command="insertOrderedList" label="Numbered list" toggle active={!!f.insertOrderedList} onRun={run} disabled={disabled}>
          {ICONS.number}
        </ToolButton>
      </div>

      <div className="tc-group tc-group-table">
        <Dropdown className="tc-dropdown-table" title="Table" label={ICONS.table} disabled={disabled}>
          {renderTablePanel}
        </Dropdown>
      </div>

      <div className="tc-group tc-group-insert">
        <Dropdown
          className="tc-dropdown-link"
          title="Insert link"
          label={ICONS.link}
          active={!!f.link}
          disabled={disabled}
          onOpen={openLinkPanel}
          onClose={clearPendingHighlight}
        >
          {renderLinkPanel}
        </Dropdown>
        <ToolButton command="unlink" label="Remove link" onRun={run} disabled={disabled}>
          {ICONS.unlink}
        </ToolButton>
        <Dropdown className="tc-dropdown-image" title="Insert image" label={ICONS.image} disabled={disabled}>
          {renderImagePanel}
        </Dropdown>
      </div>

      <div className="tc-group tc-group-block">
        <MenuSelect
          className="tc-dropdown-block"
          label="Block style"
          placeholder="Normal Text"
          command="formatBlock"
          options={BLOCK_FORMATS}
          onRun={run}
          value={block.value}
          display={block.display}
          onOpen={syncBeforeMenuOpens}
          disabled={disabled}
        />
      </div>

      <div className="tc-group tc-group-symbol">
        <Dropdown className="tc-dropdown-symbol" title="Symbols" label="Symbols" disabled={disabled}>
          {renderSymbolPanel}
        </Dropdown>
      </div>

      <div className="tc-group tc-group-history">
        <ToolButton command="undo" label="Undo" onRun={run} disabled={disabled}>
          {ICONS.undo}
        </ToolButton>
        <ToolButton command="redo" label="Redo" onRun={run} disabled={disabled}>
          {ICONS.redo}
        </ToolButton>
      </div>
    </div>
  );
};
Toolbar.displayName = "TextCrafterToolbar";

const MemoToolbar = memo(Toolbar);
MemoToolbar.displayName = "TextCrafterToolbar";

export default MemoToolbar;
