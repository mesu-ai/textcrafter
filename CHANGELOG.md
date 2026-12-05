# Changelog

## [3.0.0] - 2026-12-05

### Performance
- Typing no longer re-renders the editor UI. The editor is split into a tiny controlled shell and a memoized view fed only stable props, so the toolbar and editor body don't re-render on keystrokes, even when `onChange` is an inline arrow function (verified with React render tracking in Chrome).
- Toolbar controls (buttons, menus, color pickers, dropdowns) are memoized with hoisted icons and stable callbacks. A selection change re-renders only the controls whose state changed. Typing in the link/image URL fields re-renders only that panel, and dragging a color picker re-renders only that picker.
- Per keystroke: one HTML serialization, no full-document scans (deprecated-markup cleanup runs only for paste/drop/format/undo input), no placeholder check for non-trivial content, and no DOM writes when nothing changed.
- Drag-over and image resize cause no React renders (class toggles / one style write per animation frame).
- Measured in a Next.js 15 production build: ~1.5 ms per keystroke on a normal document; ~7 ms on a 2,000-paragraph (157 KB) document, of which ~6 ms is the browser's own contenteditable editing.

### CSS isolation
- Element ids were replaced by namespaced `tc-` classes (`.textcrafter`, `.tc-toolbar`, `.tc-content`, `.tc-active`, ...), and every rule is scoped to the editor. Previously the generic class names could restyle the host app's own `.toolbar`, buttons, headings and lists, and host rules such as `.toolbar`, `.content-area`, `.active` and `.open` could restyle the editor. Verified in Chrome: no leaks in either direction. See "Upgrading from 2.0" in the README for the class map.
- A leftover `selected` class that older versions saved into image markup is removed when content is loaded.

### Theming
- New `theme` prop (`"system"` | `"light"` | `"dark"`, also on `Toolbar`). Previously the editor always followed the OS setting, so apps with their own theme toggle (next-themes, Tailwind `dark` class) showed a dark editor on a light page, or the other way round.
- `--textcrafter-*` variables are now read-only for TextCrafter: built-in defaults live in private `--tc-*` variables. Any value you set (`:root`, a wrapper, an editor/toolbar class, your own `.dark` selector) always wins, regardless of import order.
- Native controls inside the editor (color pickers, scrollbars) now use the editor's color scheme.

### Fixed (styling)
- Headings, paragraphs and lists inside the editor kept their look under global CSS resets (e.g. Tailwind preflight made headings plain text and removed bullets). Content styles are built in with low specificity, so your own CSS still overrides them.
- Table colors are translucent, so new tables are readable in dark mode; tables created by older versions are fixed up inside the editor.
- Menu triggers show a dropdown arrow (light and dark); table action labels wrap on narrow screens instead of overflowing.

### Dependencies
- TypeScript 6.0, Jest 30, jsdom 26 (via jest-environment-jsdom 30), @testing-library/jest-dom 8, @types/react 19, Rollup 4.69, @rollup/plugin-terser 1.0. TypeScript 7 (native) is not used yet: it has no JavaScript compiler API, which `@rollup/plugin-typescript` and ts-jest need.
- Removed unused `@testing-library/user-event` and `ts-node` (Jest config is now `jest.config.js`).
- `react`/`react-dom` peer range is now `>=16.8` (hooks are required).

### Fixed
- **Multiple editors on one page**: dropped images, the drop overlay, the "Browse files" button, table actions and active-format detection always targeted the first editor (shared ids). Every instance is now isolated.
- **Responsive dropdowns**: table, link, image, alignment and symbol panels were clipped by the editor (`overflow-y: auto`) or pushed off-screen on small devices. Panels now open on click/tap, close on outside click/Escape, and are kept inside the viewport.
- **Deprecated HTML**: text color, highlight, font family and font size produced `<font>` tags and strikethrough produced `<strike>`. Output is now `<span style="...">` and `<s>`, and legacy `<font>`/`<strike>` content (stored or pasted) is upgraded automatically.
- **Picking a font, size or color before typing** (nothing selected) typed `<font size="7">`, `<font face>` or `<font color>`, which stayed in the saved HTML. The text typed next is now wrapped in `<span style>` with the px size shown in the menu (Small is 14px; the legacy size 2 rendered at 13px). The pick is dropped when the caret moves or the editor loses focus, and the font size label then shows the size at the caret again.
- **First line not in a paragraph**: in an empty editor the first line was bare text (`Line one<p>Line two</p>`), so it was spaced differently from the other lines. Every line is now a block: an empty editor holds `<p><br></p>`, and bare top-level text in loaded, pasted or typed content is wrapped in `<p>`. An empty editor still reports `""` to `onChange`, so required-field checks keep working.
- Menus opened right after moving the caret briefly highlighted the previous font or size, which then faded out. They now open on the value at the caret, and only hovering animates.
- Table add/remove row/column did not call `onChange` and always edited the first table on the page; they now edit the table containing the caret.
- Inserting a table replaced the whole editor content (`innerHTML +=`), losing the caret and undo history; it is now inserted at the caret.
- Images and tables are inserted with the native editing command, so Undo/Redo work for them.
- Images are dropped at the pointer position; multiple files are supported; dragging text inside the editor no longer shows the image overlay or blocks native text drag & drop; dropping on the toolbar no longer opens the file in the browser.
- The image `selected` class and the temporary link highlight `<span>` leaked into the `onChange` HTML.
- Image resize distorted images when `max-width` applied; resize now keeps the aspect ratio and works with touch (pointer events).
- Upload and delete failures are caught and logged instead of causing unhandled promise rejections.
- In Chrome, pasted content and links inserted at the caret were saved with junk `background-color: rgba(0, 0, 0, 0)` styles and extra `<span>` wrappers; the saved HTML is now clean.
- The CommonJS build (`dist/index.cjs.js`) could not be loaded because the package is `"type": "module"`; it is now `dist/index.cjs` with an `exports` map.
- CSS variables had no defaults, so buttons and borders were invisible unless the app defined every variable.

### Security
- `javascript:`, `vbscript:` and non-image `data:` URLs are rejected for links and images; inserted URLs and file names are HTML-escaped.
- Links open with `rel="noopener noreferrer"`.

### Added
- `placeholder` prop.
- `pasteMode` prop (`"clean"` default, `"keep"`, `"plain"`): pasted Word/Google Docs/web content is cleaned to match content typed in the editor.
- Paste images from the clipboard; Delete/Backspace removes a selected image.
- "Delete Table" action; editing an existing link when the caret is inside it; bare domains become `https://` links and emails become `mailto:` links.
- Font family, font size and block style menus show the value at the caret, like the alignment button, and highlight it in the list. A font picked before typing is shown right away. Fonts and sizes not in the menu (e.g. pasted Calibri, 13px) are shown by name or px value.
- Accessible names, `aria-pressed` and `aria-expanded` on toolbar controls; `role="toolbar"`.
- Larger touch targets on touch screens; built-in light/dark defaults for all `--textcrafter-*` variables plus new tokens (`--textcrafter-accent`, `--textcrafter-toolbar-bg`, `--textcrafter-text`, ...).
- `"use client"` directive in the bundle for the Next.js App Router.
- Resizable editor height: a new `resizable` prop adds a corner handle that resizes the writing area vertically, like a textarea. It works with the mouse, touch and the keyboard (arrow keys, Shift for larger steps, Home/End for the min/max height), follows the pointer inside scaled or zoomed containers, and exposes the current height to screen readers. `height` (default 300px), `minHeight` (default 150px) and `maxHeight` set the size and limits, and `onResize` reports the new height so apps can remember it. Off by default: without `resizable` the editor renders and behaves exactly as before. Dragging causes no React renders, and the height is never part of the `onChange` HTML.
- Scrollbar colors follow the editor theme: new `--textcrafter-scrollbar-thumb` and `--textcrafter-scrollbar-track` variables (track transparent by default). Before, the native scrollbar could stay dark in a light editor (or the reverse), depending on the host page and browser.
- `ariaLabel` (default "Rich text editor") and `ariaLabelledBy` props: the writing area now has an accessible name.

### Accessibility
- Tables can be inserted with the keyboard: the size grid is a single tab stop, the arrow keys move through it and Enter or Space inserts the focused size.
- Escape in a toolbar dropdown returns focus to its button instead of dropping it on the page.
- Dropdown buttons are disclosure buttons with `aria-expanded` (no `aria-haspopup`, which would announce a menu).
- Text contrast meets WCAG AA (4.5:1): the default light accent is darker (`#2977ff` -> `#1a66e0`, used for links and active options), and the size hints in the font size menu are less faded. A `--textcrafter-accent` you set still wins.

### Changed
- Element ids were replaced by classes (see "Upgrading from 2.0" in the README).
- Colors are applied when the color picker closes, so one pick is one undo step.
- Font size "Small" is now 14px (was 13px), also for pasted `<font size="2">`. Text saved at 13px keeps its size.
- The block style control is a menu like font family/size instead of a native `<select>`, so the editor keeps focus while it is open. Options preview their style.
- Table action labels: Insert Row, Delete Row, Insert Column, Delete Column, Delete Table (were Add/Remove). The `onCommand` names are unchanged.
- Tooling: TypeScript `moduleResolution: bundler` (type-check was failing), Jest only runs `*.test.ts(x)` files, CI runs on Node 22/24 with type-check, coverage and build.

## [2.0.0] - 2026-01-15

### Added
- **Dark Mode & Light Mode Support**:
  - Added automatic theme detection based on system preferences (`prefers-color-scheme`).
  - Full CSS variable support for seamless theme switching between light and dark modes.
  - Improved color consistency across all editor components in both themes.

- **Image Resize Option**:
  - Added drag-to-resize functionality for images within the editor.
  - Images can now be resized while maintaining aspect ratio.
  - Enhanced visual feedback with selection indicators when image is active.

- **Customize Toolbar with Variable Colors**:
  - Introduced CSS custom properties for toolbar styling: `--textcrafter-button-bg`, `--textcrafter-button-bg-hover`, `--textcrafter-button-secondary-bg`, `--textcrafter-dropdown-bg`, `--textcrafter-border`.
  - Users can now customize toolbar appearance by overriding CSS variables in their own stylesheets.
  - Full theming support for buttons, dropdowns, and interactive elements.

### Changed
- **Link Anchoring**:
  - Improved anchor tag creation and link management for better reliability.
  - Enhanced selection behavior when inserting or editing links.

- **Image Upload Optimized**:
  - Streamlined image upload process with improved performance.
  - Better error handling for failed uploads.
  - Support for both base64 and URL-based image storage.

- **TypeScript Configuration**:
  - Updated `tsconfig.json` target from ES6 to ES2017 to support modern JavaScript features.

- **CSS Variable Structure**:
  - Refactored `index.css` to consolidate CSS variables and reduce redundancy.
  - Improved media query organization for better maintainability.

- **Utility File Naming**:
  - Renamed `caretPlace.ts` to `caret.ts` for consistency.
  - Fixed typo: `warpSelection.ts` → `wrapSelection.ts`.

- **Performance Improvements**: Overall optimization of editor and toolbar interactions.

### Fixed
- **Image Upload Option**:
  - Fixed image upload dialog not properly handling file selection.
  - Resolved issues with image deletion callback integration.

- **Active Format Issues**:
  - Fixed toolbar buttons not correctly reflecting active formatting state.
  - Improved button state detection for bold, italic, underline, and other formatting options.

- **Design Issues**:
  - Fixed image remaining selected after clicking outside the editor area.
  - Improved click handler for proper image deselection behavior.
  - Resolved CSS alignment issues in toolbar and editor components.
  - Enhanced visual consistency between light and dark modes.

---

## [1.0.0-stable-2] - 2025-05-19

### Added
- **Insert Image from Device**:  
  - Users can now upload and insert images directly from their device into the editor.

- **Link & Anchor Insertion**:  
  - Support added for inserting hyperlinks and anchor tags with improved UI and selection behavior.

### Changed
- **Image Insertion via URL**:  
  - Optimized the insertion of images from external links (e.g., `src` URLs) for better performance and reliability.

- **Color Picker Behavior**:  
  - Improved user experience for both text color (`foreColor`) and background highlight (`hiliteColor`) selection tools.

- **Table Management**:  
  - Enhanced the add/remove row and column functionality to be more stable and consistent across browsers.

- **List Handling**:  
  - Fixed issues with ordered and unordered list insertion logic to ensure predictable structure.

### Fixed
- **Toolbar Layout & Design**:  
  - Resolved multiple UI inconsistencies and alignment issues in the toolbar for a cleaner user interface.

- **Editor Selection Stability**:  
  - Fixed bugs related to text selection retention and behavior after interactions with toolbar components.

- **General Improvements**:  
  - Overall optimization of toolbar interactions and styling for smoother editing workflow.


## [1.0.0] - 2025-2-25

### Added
- **Image Management**: 
  - User can decide how to serve the image to editor, he can save direct `base64` or `image-url`.
  - External functionality added for server related work. No security risk.

- **Custom Toolbar & Editor**:
  - User can customize the toolbar and editor as per requirement.

### Changed
- **Added Latest and Oldest React Compatibility**:
  - Package can work with latest and oldest react.
  
### Fixed
- **Cursor Behavior in Symbol Insertion**:
  - Resolve some minor bugs and make it stable now.

---

## [1.0.0-beta.6] - 2024-12-12

### Added
- **Keyboard Accessibility**: 
  - Added `role="button"` and `tabIndex={0}` to interactive elements for better screen reader support and keyboard navigation.
  - Enhanced focus management with `Enter` and `Space` key activation for interactive toolbar components.

### Changed
- **HTML Table Creation**:
  - Updated table generation to use inline styles instead of CSS classes for improved portability when sharing HTML content.
  - Enhanced `addRow` and `addColumn` functionality to dynamically apply inline styles, ensuring consistent table design for all rows and columns.
  - Header cells (`<th>`) in the first row now include inline styles directly for better visibility when exported.
  
### Fixed
- **Cursor Behavior in Symbol Insertion**:
  - Resolved an issue where symbols were not inserted at the current cursor position.

---

## [1.0.0-beta.4] - 2024-12-11

### Added
- **Performance Optimization**: Improved toolbar selection responsiveness and editor performance during real-time usage.

### Changed
- **Toolbar Selection**: Updated toolbar button selection logic and resolved conflicts with form submission on click.

---

## [1.0.0-beta.2] - 2024-11-12

### Added
- **Table Functionality**: Introduced the ability to create tables with customizable rows and columns.
  - The first row is designated as the table header with a background color of `#f1f1f1`.
  - Tables are responsive; for viewports narrower than 768px, horizontal scrolling is enabled to ensure content accessibility.

### Changed
- **Table Styling**: Updated table generation to include inline styles for better consistency across different platforms.
  - Tables now have a width of 100%, collapsed borders, and a margin of 10px 0.
  - Table cells feature padding of 8px, centered text alignment, a border of 1px solid `#ddd`, and a minimum width of 80px.

---

## [1.0.0-beta.1] - 2024-11-11

### Added
- New icons for text alignment and formatting in the toolbar.
- Drag and drop image upload functionality.
- Support for inserting and removing links.
- Customizable toolbar with new styling options.

### Changed
- Improved performance of the editor with large documents.
- Updated dependencies to the latest versions.
- Enhanced the user interface for better accessibility.

### Fixed
- Resolved an issue where the editor would not retain formatting after a page refresh.
- Fixed a bug causing the toolbar to disappear in certain scenarios.
- Corrected typos and formatting issues in the documentation.
