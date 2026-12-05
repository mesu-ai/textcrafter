# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

TextCrafter is a React rich-text editor published to npm as `textcrafter`. It is a library: React and react-dom are peer dependencies (16–19) and are kept out of the bundle. Users import `{ Editor }` (also the default export) and `{ Toolbar }`, plus the stylesheet `textcrafter/dist/styles.min.css`.

## Commands

```bash
npm test                      # Jest (ts-jest, jsdom)
npm run test:watch
npm run test:coverage         # enforces 70% global threshold (branches/functions/lines/statements)
npx jest src/__tests__/utils/table.test.ts      # single file
npx jest -t "renders initial content"           # single test by name
npm run typecheck             # tsc for the library (tsconfig.json) and the tests (tsconfig.test.json)

npm run build                 # Rollup production build -> dist/ (minified, no sourcemaps)
npm run build:dev             # unminified, inline sourcemaps
```

The root package has no lint script. `prepublishOnly` runs typecheck, test and build. CI ([.github/workflows/test.yml](.github/workflows/test.yml)) runs typecheck, test:coverage and build on Node 22.x/24.x for pushes and PRs to `dev` and `main`. Work happens on `dev`, and `main` is the release branch.

Jest only picks up `src/**/*.test.ts(x)`. [src/__tests__/setup.ts](src/__tests__/setup.ts) is a setup file, not a test. The Jest config is [jest.config.js](jest.config.js), plain ESM, so ts-node isn't needed. Tests compile with [tsconfig.test.json](tsconfig.test.json), which extends the library config and only adds Jest types. The toolchain is TypeScript 6 and Jest 30. Don't upgrade to TypeScript 7 (the native compiler): it has no JavaScript compiler API, which `@rollup/plugin-typescript` and ts-jest need, and ts-jest's peer range is `typescript <7`. CSS imports type-check through [src/css.d.ts](src/css.d.ts), with `noUncheckedSideEffectImports` on.

### Example app

[examples/react/](examples/react/) is a separate Vite app (port 3020) with its own `package.json` and ESLint config. It imports `textcrafter` but does not list it as a dependency. To test local changes there, run `npm run build` at the root and install the build into the example (for example, with `npm pack` and the resulting `.tgz`, or `npm link`).

## Build output

[rollup.config.js](rollup.config.js) bundles `src/index.ts` into `dist/index.js` (ESM) and `dist/index.cjs` (CJS), and adds a `"use client"` banner to both. Terser runs with `directives: false` so the banner survives minification.

- The CJS file must keep the `.cjs` extension, because the package is `"type": "module"`.
- `package.json` `exports` lists the allowed entry points. A new public file path must be added there. The stylesheet is exported twice, as `./dist/styles.min.css` and as the alias `./styles.css`.
- The `"use client"` banner lets Next.js App Router import the editor directly, so the code must also be safe to load on the server. Use `useIsomorphicLayoutEffect` ([src/utils/useIsomorphicLayoutEffect.ts](src/utils/useIsomorphicLayoutEffect.ts)), not `useLayoutEffect`.
- The postcss plugin extracts all imported CSS into `dist/styles.min.css`, and consumers import that file themselves.

## Architecture

The editor works directly on a `contentEditable` div. It has no document model, and the HTML string is the only source of truth. Editing goes through the deprecated `document.execCommand`, wrapped by `exec()` in [Editor.tsx](src/components/Editor.tsx). `exec()` returns `false` instead of throwing, and every command has a fallback, because jsdom has no `execCommand`. As a result, **unit tests exercise the fallback paths and not the native browser behavior.**

- **Render performance is a tested contract** ([src/__tests__/components/renders.test.tsx](src/__tests__/components/renders.test.tsx)). `Editor` is a thin controlled shell. It syncs `value` and stores the latest props in a `latest` ref, updated in a layout effect, never during render. The UI lives in the memoized `EditorView`, which receives only stable props, so typing never re-renders it or the Toolbar.
  - Never pass `value`, `onChange` or other consumer callbacks as props into `EditorView` or `Toolbar`. Read them from `latest.current` at call time.
  - In Toolbar, keep input state local to the component that owns it (`LinkPanel`, `ImagePanel`, `ColorPicker`).
  - Hoist icons and style objects to module level, and keep callbacks stable, so `memo` children (`ToolButton`, `MenuSelect`, `Dropdown`) bail out.
  - Every component has a `TextCrafter*` `displayName`. The names survive minification, so they show up in React DevTools and in render tracking.
- **Per-keystroke work must stay small.** `handleInput` runs `normalizeDeprecatedMarkup` only for `insertFrom*`, `format*` and `history*` input types. `emitChange` serializes `innerHTML` exactly once. Avoid DOM writes and whole-document queries on that path.
- **No ids / global queries.** Several editors can be on one page. All DOM access is through refs or is scoped to the editor root (`contentRef`). Toolbar receives `editorRef` to scope format detection. Never add `document.getElementById` or `document.querySelector` lookups for editor elements.
- **Data flow**: every mutation ends in `emitChange()`. It:
  - strips editor-only state (such as `.image-container.selected`),
  - skips duplicate output,
  - records `lastHtmlRef`.

  The `value` sync effect writes `innerHTML` only when `value !== lastHtmlRef`, so parent echoes don't reset the caret.
- **Selection**: focus often moves to toolbar inputs, such as the link URL field. Editor keeps `savedRangeRef`, updated on `selectionchange`, on toolbar `mousedown` (capture phase) and on blur. `restoreSelection()` runs before each command. The Toolbar prevents `mousedown` default on buttons, but not on inputs, selects or labels, so the editor keeps focus.
- **Commands**: Toolbar only calls `onCommand(name, value)`, and `applyCommand` in Editor handles everything. This includes the table actions (`addRow`, `removeRow`, `addColumn`, `removeColumn`, `deleteTable`), which use [src/utils/table.ts](src/utils/table.ts). Those helpers take `(root, range)` and act on the table containing the caret.
- **Typing style**: font, size, color and highlight picked at a *collapsed* caret never call `execCommand`, because Chrome's typing style then types `<font size="7">`. `applyCommand` stores the CSS in `typingStyleRef` (keyed to the caret node/offset), and a native `beforeinput` listener inserts the typed text as `<span style>` through `insertHTML`, which keeps undo. Moving the caret or blurring outside `.textcrafter` drops it. Toolbar tracks the same pick separately for its labels (`typingStyleRef` there), since it also works standalone.
- **Block structure**: every top-level child of `.tc-content` is a block ([src/utils/blocks.ts](src/utils/blocks.ts)). Empty content is `<p><br></p>`, but `emitChange` reports `""` when the editor is empty, so consumers' required checks still work. Full pass (`ensureBlockStructure`) on `value` sync, commands, paste and `insertFrom*/format*/history*` input. Plain typing only walks up from the caret (`ensureBlockAtCaret`).
- **Caret-safe mutations**: moving a node resets a selection inside it, so DOM rewrites during editing go through `preserveSelection` ([src/utils/selection.ts](src/utils/selection.ts)).
- **No deprecated markup**: color, highlight, font family and font size commands run with `styleWithCSS` on. Afterwards, `normalizeDeprecatedMarkup` ([src/utils/normalize.ts](src/utils/normalize.ts)) rewrites any leftover `<font>`/`<strike>` and keyword font sizes into px. It also runs on input (paste) and on incoming `value`.
- **Chrome's insertHTML strips inline styles** that match the stylesheet. `ensureResponsiveImages` re-adds `max-width`/`height` on images after each insert.
- **Paste**: `handlePaste` reads `latest.current.pasteMode`.
  - `"clean"` (default) and `"keep"` run `cleanPastedHTML` ([src/utils/paste.ts](src/utils/paste.ts)). It parses the clipboard HTML in an inert document and rebuilds it from an allowlist: structure and author-chosen formatting are kept, Word/Google Docs print styling is dropped, and Word's fake bullets become real lists. `"keep"` also keeps font families and sizes.
  - `"plain"`, or a clean result of `""`, falls back to `textToHTML`.
  - Images with local-file sources are skipped, with a console warning.
  - A result that is a single paragraph is returned inline, so pasting into a paragraph doesn't split it.
  - Paste fixtures are covered in [paste.test.ts](src/__tests__/utils/paste.test.ts).
- **Image insertion**: without `isServer`, images are inlined as base64. With `isServer`, `handleImageUpload` must resolve to a URL, and upload errors are caught and logged. Drag and drop is scoped to the editor instance and inserts at the pointer. The drop overlay is toggled through `classList`, not React state.
- **URLs**: everything inserted goes through `sanitizeUrl`/`normalizeLinkUrl`/`escapeHtml` ([src/utils/sanitize.ts](src/utils/sanitize.ts)).
- **Images**: an image is inserted as `<div class="image-container" contenteditable="false"><img …></div>`. The "remove" badge and the resize handle are CSS pseudo-elements, hit-tested by coordinates (`DELETE_ZONE`, `RESIZE_ZONE`). Changing their size means editing both [Editor.tsx](src/components/Editor.tsx) and [editor.css](src/styles/editor.css).
- **Resizable height** (`resizable` prop, opt-in): React sets `height`/`min-height`/`max-height` inline on `.tc-content`, and only when those props change. The `.tc-resize-handle` drag writes `style.height` directly, at most once per animation frame. Clamping uses the computed min/max height, and `onResize` (read from `latest`) fires on drag end. Heights are measured with `offsetHeight` (CSS px) and pointer deltas divided by the rect/offset ratio, so a `transform` or `zoom` on an ancestor doesn't skew the drag; jsdom has no `offsetHeight`, so it falls back to the rect. The handle's `aria-valuenow`/`-min`/`-max`/`-valuetext` are also written directly, never through React state. Scrolling lives on `.tc-content`, never on `.textcrafter`, because that would clip the toolbar dropdowns. In this mode `.tc-content` has extra right/bottom padding and images get a narrower `max-width`, because the image resize handle sits 6px outside the image. To look like a textarea, with a mouse (`pointer: fine`) `.tc-content` gets native `resize: vertical`, only so the browser paints its grip and ends the scrollbar above it; the transparent handle sits in the flow after `.tc-content` (negative top margin) covering that corner, so the native resize never starts. Touch gets the handle's own SVG grip. In the default `.tc-frame` the content cancels the frame's right/bottom padding so the scrollbar touches the border.
- **Dropdowns**: [Dropdown.tsx](src/components/Dropdown.tsx) opens on click and shifts its panel horizontally to stay inside the viewport. It is a disclosure (`aria-expanded`, panel `role="group"`), not a menu, so no `aria-haspopup`. Escape returns focus to the trigger when focus was inside. The table size grid uses a roving tabindex and its keys act on the focused cell, not the hover highlight. Use `data-autofocus`, not `autoFocus`, for inputs inside a panel: React's `autoFocus` runs before positioning and scrolls the page sideways.
- **CSS isolation**: [editor.css](src/styles/editor.css) has no ids, and every UI class carries the `tc-` prefix.
  - Every rule is scoped under `.textcrafter` (the editor root) or `.tc-toolbar` (the toolbar, which also works standalone).
  - Never add a generic class name (`active`, `selected`, `open`, `toolbar`, ...) or an unscoped rule. Host-app CSS and ours must not match each other's elements.
  - Content markup that gets saved into users' HTML keeps its historical names: `image-container` and `table-wrapper`. Editor-only state on that markup uses `tc-` classes (`tc-selected`), which `emitChange` strips from the output.
- **Theming**: [editor.css](src/styles/editor.css) is class-only.
  - The public `--textcrafter-*` variables are **never defined** by the library, only read, as `var(--textcrafter-x, var(--tc-x))`. That's why a consumer's value always wins.
  - The defaults are private `--tc-*` variables on `.textcrafter` and `.tc-toolbar`. They follow `prefers-color-scheme`, unless the element has `data-textcrafter-theme="light|dark"`, which the `theme` prop sets on both elements.
  - `--tc-accent` is also a text color (links, active options), so it must keep 4.5:1 against white, `--tc-active-bg` and `--tc-toolbar-bg` in light mode, and against the dark backgrounds in dark mode.
  - Adding a token takes three steps: add its light default, add it to both dark blocks (the media query and the forced-dark one), and read it only through the fallback form.
- **Inline styles are intentional** in inserted tables, lists and images (see [src/utils/constant.ts](src/utils/constant.ts)). They keep the exported HTML looking right where the package CSS isn't loaded.

## Testing notes

- jsdom has no `PointerEvent`. To test pointer handlers, dispatch `new MouseEvent("pointerdown", { clientX, ... })` with `fireEvent`.
- For behavior that depends on native `execCommand`, verify in a real browser. Examples: styleWithCSS output, insertHTML keeping `contenteditable="false"`, undo.