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

const BLOCK_FORMATS = [
  ["p", "Normal Text"],
  ["h1", "Heading 1"],
  ["h2", "Heading 2"],
  ["h3", "Heading 3"],
  ["blockquote", "Blockquote"],
  ["pre", "Code Block"],
] as const;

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
  disabled?: boolean;
}

/**
 * Action menu: a Dropdown whose options are buttons. Picking one applies the command and closes
 * the menu, so the same value can be applied again. Unlike a native <select>, the trigger and
 * the options are buttons, so mousedown is prevented and the editor keeps focus and selection.
 */
const MenuSelect = memo(function MenuSelect({ className, label, placeholder, command, options, onRun, disabled }: MenuSelectProps) {
  const trigger = <span className="tc-menu-label">{placeholder}</span>;
  const renderMenu = useCallback(
    (close: () => void) => (
      <div className="tc-menu">
        {options.map(({ value, text, hint, style }) => (
          <button
            key={value}
            type="button"
            style={style}
            onClick={() => {
              onRun(command, value);
              close();
            }}
          >
            <span>{text}</span>
            {hint && <span className="tc-menu-hint">{hint}</span>}
          </button>
        ))}
      </div>
    ),
    [command, onRun, options]
  );

  return (
    <Dropdown className={`tc-dropdown-menu ${className}`} title={label} label={trigger} disabled={disabled}>
      {renderMenu}
    </Dropdown>
  );
});
MenuSelect.displayName = "TextCrafterMenuSelect";

const BlockSelect = memo(function BlockSelect({ value, onRun, disabled }: { value: string; onRun: Run; disabled?: boolean }) {
  return (
    <select value={value} aria-label="Block style" title="Block style" disabled={disabled} onChange={(e) => onRun("formatBlock", e.target.value)}>
      {BLOCK_FORMATS.map(([format, text]) => (
        <option key={format} value={format}>
          {text}
        </option>
      ))}
    </select>
  );
});
BlockSelect.displayName = "TextCrafterBlockSelect";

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

const TableSelector: FC<{ onTableCreate: (rows: number, cols: number) => void }> = ({ onTableCreate }) => {
  const [hovered, setHovered] = useState({ row: 0, col: 0 });

  return (
    <div className="tc-grid">
      {Array.from({ length: TABLE_GRID_SIZE }, (_, row) => (
        <div key={row} className="tc-grid-row">
          {Array.from({ length: TABLE_GRID_SIZE }, (_, col) => (
            <div
              key={col}
              role="button"
              aria-label={`Insert ${row + 1} by ${col + 1} table`}
              className={`tc-grid-cell${row <= hovered.row && col <= hovered.col ? " tc-grid-cell-on" : ""}`}
              onMouseEnter={() => setHovered((prev) => (prev.row === row && prev.col === col ? prev : { row, col }))}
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

  const run = useCallback<Run>((command, value) => {
    if (!latest.current.disabled) latest.current.onCommand(command, value);
  }, []);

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

      const next: ActiveFormats = {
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

      // Same values -> keep the previous object -> React bails out, no re-render.
      setActiveFormats((prev) => (sameFormats(prev, next) ? prev : next));
    };

    const onSelectionChange = debounce(detectFormatting, 100);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      onSelectionChange.cancel();
      document.removeEventListener("selectionchange", onSelectionChange);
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

  return (
    <div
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
          disabled={disabled}
        />
        <MenuSelect
          className="tc-dropdown-font-size"
          label="Font size"
          placeholder="Font Size"
          command="fontSize"
          options={FONT_SIZES}
          onRun={run}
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
        <BlockSelect value={typeof f.block === "string" ? f.block : "p"} onRun={run} disabled={disabled} />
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
