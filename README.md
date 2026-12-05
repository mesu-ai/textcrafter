# TextCrafter

**TextCrafter** is a powerful, flexible, and fully customizable rich text editor built specifically for modern React applications. It supports a comprehensive set of formatting tools and HTML elements, including text styles, tables, lists, links, and images. Designed with compatibility and ease of integration in mind, TextCrafter works seamlessly with both React and Next.js (App Router and Page Router), and supports projects written in JavaScript or TypeScript. Whether you're building a blog platform, CMS, or document editor, TextCrafter provides a robust editing experience with fast installation via npm or Yarn.

---

## Key Features

- **Rich Text Formatting**: Bold, italic, underline, strikethrough, font family and size, text and highlight color.
- **Blocks & Alignment**: Headings, blockquote, code block, horizontal line; align left, center, right or justify.
- **Lists**: Bulleted and numbered lists.
- **Tables**: Insert from a size grid; add or remove rows and columns where the caret is; delete tables.
- **Links**: Add or edit links; `example.com` becomes `https://example.com`.
- **Images**: Upload, paste, drag and drop (multiple files, dropped exactly where you point), or insert by URL. Select, resize with aspect ratio kept, and delete.
- **Your Own Image Storage**: Upload images to your server instead of embedding them as base64.
- **Undo & Redo**, **read-only mode** and a **placeholder**.
- **Resizable Height** (opt-in): A textarea-like corner handle, with mouse, touch or keyboard, and min/max limits.
- **Accessible**: The writing area has an accessible name, toolbar dropdowns and the table grid work with the keyboard, and text meets WCAG AA contrast.
- **Dark & Light Mode**: Follows the OS by default, or your app's own theme toggle through the `theme` prop.
- **Customizable Styling**: CSS variables plus your own editor and toolbar classes.
- **Multiple Editors per Page**: Every instance is fully isolated. All internal classes are namespaced (`tc-`), so the editor's CSS and your app's CSS never clash.
- **Mobile Friendly**: Click/tap dropdowns that stay inside the screen, larger touch targets, touch image resize.
- **Fast**: Typing doesn't re-render the editor or the toolbar, even with an inline `onChange`. About 20 KB gzipped (plus 3 KB of CSS).
- **Clean, Safe HTML Output**: Colors and fonts are written as `<span style>` (no deprecated `<font>`/`<strike>`), links get `rel="noopener noreferrer"`, and `javascript:` URLs are rejected.
- **Works Everywhere**: React 16.8–19, Next.js (App Router and Pages Router), TypeScript and JavaScript.

---

## Installation

To install TextCrafter, choose your preferred package manager:

### npm

```bash
npm install textcrafter
```

### Yarn

```bash
yarn add textcrafter
```

---

## Getting Started

### Basic Setup for React

1. **Import the Editor Styles**  
   Import the editor's default stylesheet into your main app component to apply necessary styles.

   ```tsx
   import "textcrafter/dist/styles.min.css";
   ```

2. **Implement the Editor Component**  
   Import and use the `Editor` component within your React component.

   ```tsx
   import React, { useState } from "react";
   import { Editor } from "textcrafter";

   const MyEditor = () => {
     const [editorContent, setEditorContent] = useState(
       "<p>Start editing...</p>"
     );

     const handleEditorChange = (content: string) => {
       setEditorContent(content);
     };

     return (
       <div>
         <Editor value={editorContent} onChange={handleEditorChange} />
       </div>
     );
   };

   export default MyEditor;
   ```

3. **External Server Functionality for Image**

```tsx
import { useState } from "react";
import "./App.css";
import { Editor } from "textcrafter";
import "textcrafter/dist/styles.min.css";

function App() {
  const [editorContent, setEditorContent] = useState("<p>Start editing...</p>");

  const handleEditorChange = (content: string) => {
    setEditorContent(content);
  };

  const handleImageUpload = async (file: File): Promise<string> => {
    // We just need the image URL
    // You can handle image with formdata or base64
    // Upload image to server and return Image URL

    const formData = new FormData();
    formData.append("image", file);

    // handle the image upload
    const response = await fetch("/api/upload-image", {
      method: "POST",
      headers: {
        Authorization: "Bearer token",
      },
      body: formData,
    });
    const data = await response.json();

    return data.imageUrl; // return the image url
  };

  const handleImageDelete = async (imgSrc: string) => {
    // Write your own delete functionality
    const response = await fetch(
      `/image-delete?src=${encodeURIComponent(imgSrc)}`,
      { method: "DELETE" }
    );
    await response.json();
  };

  return (
    <div>
      <Editor
        isServer
        value={editorContent}
        toolbarClassName="custom-toolbar" //customize toolbar
        editorClassName="custom-editor"  //customize editor
        handleImageUpload={handleImageUpload}
        handleImageDelete={handleImageDelete}
        onChange={handleEditorChange}
      />
    </div>
  );
}

export default App;
```

---

### Using TextCrafter with Next.js

#### For App Router (Next.js 13+ with React Server Components)

1. **Import Styles**  
   Import the editor styles in your root layout to apply them globally.

   ```tsx
   import "textcrafter/dist/styles.min.css";
   ```

2. **Add the Editor Component in a Client Component**  
   The editor holds state (`value`/`onChange`), so the component that renders it must be a Client Component. Start the file with `"use client"`.

   ```tsx
   "use client";

   import React, { useState } from "react";
   import { Editor } from "textcrafter";

   const PageComponent = () => {
     const [editorContent, setEditorContent] = useState("<p>Edit here...</p>");

     const handleEditorChange = (content: string) => {
       setEditorContent(content);
     };

     return (
       <div>
         <Editor value={editorContent} onChange={handleEditorChange} />
       </div>
     );
   };

   export default PageComponent;
   ```

#### For Page Router (Traditional Next.js Routing)

1. **Import Styles in the \_app Component**  
   Include the editor styles in the `_app.js` or `_app.tsx` file.

   ```tsx
   import "textcrafter/dist/styles.min.css";
   ```

2. **Add the Editor Component in Page Components**

   ```tsx
   import React, { useState } from "react";
   import { Editor } from "textcrafter";

   const HomePage = () => {
     const [editorContent, setEditorContent] = useState("<p>Edit here...</p>");

     const handleEditorChange = (content: string) => {
       setEditorContent(content);
     };

     return (
       <div>
         <Editor value={editorContent} onChange={handleEditorChange} />
       </div>
     );
   };

   export default HomePage;
   ```

---

## Configuration

### `Editor` props

| Prop | Type | Default | Description |
| --- | --- | --- | --- |
| `value` | `string` | — | HTML content (controlled). |
| `onChange` | `(html: string) => void` | — | Called with the new HTML after every change. Every line is a block (`<p>`, heading, list, ...). An empty editor reports `""`, so a required-field check like `z.string().min(1)` treats it as empty. |
| `isEditable` | `boolean` | `true` | `false` makes the editor read-only and disables the toolbar. |
| `placeholder` | `string` | — | Text shown while the editor is empty. |
| `theme` | `"system" \| "light" \| "dark"` | `"system"` | `"system"` follows the OS. Pass `"light"`/`"dark"` when your app has its own theme toggle. |
| `pasteMode` | `"clean" \| "keep" \| "plain"` | `"clean"` | `"clean"` keeps structure and meaningful formatting (headings, lists, tables, links, bold/italic, colors) and drops Word/Google Docs styling. `"keep"` also keeps font families and sizes. `"plain"` pastes text only. |
| `ariaLabel` | `string` | `"Rich text editor"` | Accessible name of the writing area, announced by screen readers. |
| `ariaLabelledBy` | `string` | — | Id of an element that names the writing area, such as your visible label (a `<label for>` can't name a contentEditable element). Takes precedence over `ariaLabel`. |
| `resizable` | `boolean` | `false` | Adds a corner handle that resizes the writing area vertically, like a textarea (mouse, touch, or the arrow keys and Home/End when the handle is focused). The area then has a fixed height and scrolls its content. When `false`, the area grows with its content. |
| `height` | `number \| string` | `300` | Starting height when `resizable` (a number is px, a string is any CSS length such as `"50vh"`). |
| `minHeight` | `number \| string` | `150` | Smallest height the handle allows when `resizable`. |
| `maxHeight` | `number \| string` | — | Largest height the handle allows when `resizable`. |
| `onResize` | `(height: number) => void` | — | Called with the new height in px after the user resizes. Store it and pass it back as `height` to remember the size. |
| `isServer` | `boolean` | `false` | Use `handleImageUpload` / `handleImageDelete` instead of inlining images as base64. |
| `handleImageUpload` | `(file: File) => Promise<string>` | — | Upload an image and resolve with its URL. Errors are caught and logged. |
| `handleImageDelete` | `(src: string) => Promise<void>` | — | Called when an image is removed from the editor. |
| `editorClassName` | `string` | — | Replaces the default editor frame styles. |
| `toolbarClassName` | `string` | — | Replaces the default toolbar styles. |

### Toolbar features

- **Font Family / Size**: Arial, Courier New, Georgia, Tahoma, Times New Roman, Verdana; sizes Tiny 10px, Small 14px, Regular 16px, Medium 18px, Large 24px, Extra Large 32px, Huge 48px. Like the alignment button, both menus show the font and size at the caret (a font or size not in the menu, such as pasted Calibri, is shown by its own name or px value).
- **Text Formatting**: Bold, italic, underline, strikethrough, clear formatting, text & highlight color.
- **Text Alignment**: Left, center, right, justify.
- **Lists**: Bulleted and numbered lists.
- **Tables**: Pick a size from the grid (with the keyboard: arrow keys, then Enter or Space). Insert or delete rows and columns next to the cell your caret is in (Insert Row adds below, Insert Column adds to the right), or delete the table.
- **Links**: Select text and add a link (typing `example.com` becomes `https://example.com`). With the caret inside a link, the same button edits it.
- **Images**: Upload, paste, drag and drop, or insert by URL. Click an image to select it; drag the corner handle to resize, press Delete/Backspace or the "remove" badge to delete.
- **Blocks & Symbols**: Normal text, headings 1–3, blockquote and code block from a menu that shows the block at the caret; common symbols and emoji.

### Security note

TextCrafter blocks `javascript:`/`data:` URLs in links and images and escapes inserted values, but `onChange` returns raw HTML. **Always sanitize the HTML on your server (e.g. with DOMPurify) before rendering content that came from users.**

---

## Styling & Customization

TextCrafter provides extensive customization options through CSS variables and className props. You can easily modify the appearance to match your application's design system.

### Available CSS Variables

All variables have built-in light and dark defaults, so the editor looks right without any setup. Dark defaults follow the OS, or the `theme` prop (see [Theme Toggle Example](#theme-toggle-example)). Set only the ones you want to change.

```css
/* Buttons */
--textcrafter-button-bg: Background color for toolbar buttons
--textcrafter-button-bg-hover: Hover state for toolbar buttons
--textcrafter-button-secondary-bg: Background color for secondary buttons (URL "attach" buttons)
--textcrafter-button-secondary-bg-hover: Hover state for secondary buttons

/* Dropdown & Toolbar */
--textcrafter-dropdown-bg: Dropdown panel background color
--textcrafter-border: Border color for UI elements
--textcrafter-toolbar-bg: Default toolbar background
--textcrafter-text: Default toolbar text color

/* Accents & content */
--textcrafter-accent: Active buttons, links, selection outline, drop overlay
--textcrafter-active-bg: Background of active (pressed) buttons
--textcrafter-muted: Placeholder and blockquote text
--textcrafter-code-bg: Code block background
--textcrafter-editor-bg: Editor background (transparent by default)
--textcrafter-overlay-bg: "Drop your image here" overlay background
--textcrafter-danger: Image "remove" badge
--textcrafter-scrollbar-thumb: Scrollbar thumb (resizable editor, dropdown panels, wide tables)
--textcrafter-scrollbar-track: Scrollbar track (transparent by default, so it shows the editor background)
```

How overrides behave:

- **Your value always wins.** A variable you set anywhere (`:root`, a wrapper, your `editorClassName`/`toolbarClassName`, or your own `.dark` selector) overrides the built-in default, regardless of CSS import order.
- **Scope it to customize one editor.** Set the variable on a wrapper or your `editorClassName` to change a single editor. Setting it on `:root` changes all of them.
- **An override applies in both themes.** If you set colors only for light mode, they are also used in dark mode, which can produce dark text on a dark toolbar. Override colors in pairs (background *and* text), and give dark values under your own dark selector:

```css
:root {
  --textcrafter-button-bg: #ffffff;
  --textcrafter-text: #111111;
}
.dark {
  --textcrafter-button-bg: #1e1e1e;
  --textcrafter-text: #eeeeee;
}
```

- `--textcrafter-toolbar-bg` and `--textcrafter-text` style the default toolbar frame. If you pass `toolbarClassName`, that class replaces the frame, so style it there. Likewise, `editorClassName` replaces the default editor border and padding.

Headings, paragraphs and lists inside the editor have built-in styles that survive global CSS resets such as Tailwind's preflight. They use low specificity, so a rule like `.custom-editor h1 { font-size: 2.5rem; }` overrides them.

#### Resizable editor with your own frame

With `resizable`, the writing area (`.tc-content`) scrolls, like a textarea. Padding on your `editorClassName` frame sits outside that scrolling area, so it pushes the scrollbar and the resize grip away from the border. To keep them against the border, as a textarea does, leave the frame's right and bottom padding at `0` and put that spacing on the toolbar and `.tc-content` instead:

```css
.custom-editor {
  padding: 10px 0 0 10px; /* top and left only */
  border: 1px solid #ababab;
  border-radius: 5px;
}

.custom-editor .tc-toolbar {
  margin-right: 10px;
}

.custom-editor .tc-content {
  padding-right: 10px;  /* inside the scrolling area, like textarea padding */
  padding-bottom: 10px;
  border-bottom-right-radius: 4px; /* the frame's radius minus its border */
}
```

The default frame (no `editorClassName`) already does this.

### Customization in React

#### Step 1: Create Custom Styles

Create a custom CSS file. You don't need to repeat the default colors: light and dark defaults are built in, so set only what you want to change.

```css
/* custom-styles.css */

/* Colors: only what you want to change (this one works in light and dark mode). */
:root {
  --textcrafter-accent: #7c3aed;
}

/* Frames: these classes replace the default toolbar/editor frame. */
.custom-toolbar {
  background-color: #f3f3f3;
  border: 1px solid #ebebeb;
  border-radius: 5px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.custom-editor {
  padding: 10px;
  background-color: white;
  border: 1px solid #ababab;
  border-radius: 5px;
}

/*
 * Dark versions of your frames. This media query follows the OS setting.
 * If you pass the `theme` prop, use your app's dark selector instead (e.g. `.dark .custom-toolbar`).
 */
@media (prefers-color-scheme: dark) {
  .custom-toolbar {
    background-color: #282628;
    border: 1px solid #6f6e6f;
  }

  .custom-editor {
    background-color: #383838;
    border: 1px solid #6f6e6f;
  }
}
```

#### Step 2: Use Custom Styles in Your Component

```tsx
import React, { useState } from "react";
import { Editor } from "textcrafter";
import "textcrafter/dist/styles.min.css";
import "./custom-styles.css";

function App() {
  const [editorContent, setEditorContent] = useState("<p>Start editing...</p>");

  const handleEditorChange = (content: string) => {
    setEditorContent(content);
  };

  return (
    <div>
      <h1>TextCrafter Editor</h1>
      <Editor
        value={editorContent}
        onChange={handleEditorChange}
        toolbarClassName="custom-toolbar"
        editorClassName="custom-editor"
      />
    </div>
  );
}

export default App;
```

### Customization in Next.js

#### For App Router (Next.js 13+)

1. **Create your custom styles file** at `app/styles/textcrafter-custom.css`, with the same content as `custom-styles.css` in [Customization in React](#customization-in-react).

2. **Import styles in your layout.tsx:**

```tsx
import "textcrafter/dist/styles.min.css";
import "./styles/textcrafter-custom.css";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
```

3. **Use the Editor in your page:**

```tsx
"use client";

import { useState } from "react";
import { Editor } from "textcrafter";

export default function EditorPage() {
  const [content, setContent] = useState("<p>Edit here...</p>");

  return (
    <div>
      <h1>TextCrafter Editor</h1>
      <Editor
        value={content}
        onChange={setContent}
        toolbarClassName="custom-toolbar"
        editorClassName="custom-editor"
      />
    </div>
  );
}
```

#### For Page Router (Traditional Next.js)

1. **Add styles to your _app.tsx:**

```tsx
import "textcrafter/dist/styles.min.css";
import "../styles/textcrafter-custom.css";

function MyApp({ Component, pageProps }) {
  return <Component {...pageProps} />;
}

export default MyApp;
```

2. **Use the Editor in your pages:**

```tsx
import { useState } from "react";
import { Editor } from "textcrafter";

export default function HomePage() {
  const [content, setContent] = useState("<p>Edit here...</p>");

  return (
    <div>
      <h1>TextCrafter Editor</h1>
      <Editor
        value={content}
        onChange={setContent}
        toolbarClassName="custom-toolbar"
        editorClassName="custom-editor"
      />
    </div>
  );
}
```

### Theme Toggle Example

By default the editor follows the operating system theme. If your app has its own light/dark toggle, pass it with the `theme` prop, so the editor matches your app even when the OS setting differs:

```tsx
import { useState } from "react";
import { Editor } from "textcrafter";
import "textcrafter/dist/styles.min.css";

function App() {
  const [editorContent, setEditorContent] = useState("");
  const [isDarkMode, setIsDarkMode] = useState(false);

  return (
    <div>
      <button onClick={() => setIsDarkMode(!isDarkMode)}>
        Toggle {isDarkMode ? "Light" : "Dark"} Mode
      </button>

      <Editor value={editorContent} onChange={setEditorContent} theme={isDarkMode ? "dark" : "light"} />
    </div>
  );
}

export default App;
```

With **next-themes**: `const { resolvedTheme } = useTheme();` then `<Editor theme={resolvedTheme === "dark" ? "dark" : "light"} ... />`.

---

## Upgrading from 2.0

- The editor no longer uses element ids, and every internal class is now namespaced with `tc-`, so the editor's CSS can't clash with your app's classes in either direction. If you targeted the old ids or classes in CSS, use these instead:

  | 2.0 | Now |
  | --- | --- |
  | `#editor-container` / `.editor-canvas` | `.textcrafter` |
  | `.default-editor-canvas` | `.tc-frame` (removed when you pass `editorClassName`) |
  | `.editor-canvas-editable` | `.tc-editable` |
  | `#content-area` | `.tc-content` |
  | `#toolbar` / `.toolbar` | `.tc-toolbar` |
  | `.default-toolbar-class` | `.tc-toolbar-frame` (removed when you pass `toolbarClassName`) |
  | `#editor-drop-overlay` | `.tc-drop-overlay` |
  | `#font-group`, `#color-group`, ... / `.toolbar-group` | `.tc-group.tc-group-font`, `.tc-group-color`, ... |
  | `.active` (toolbar button) | `.tc-active` |
  | `.selected` (image) | `.tc-selected` |

  Prefer the `--textcrafter-*` variables and the `editorClassName`/`toolbarClassName` props over internal classes where you can. The content markup saved in your HTML is unchanged (`image-container`, `table-wrapper`), so CSS you wrote for displaying saved posts keeps working. A leftover `selected` class that 2.0 saved into image markup is removed automatically when the content is loaded.
- New tables are created without `id="editor-custom-table"` and with empty cells. Existing tables keep working.
- Toolbar dropdowns now open on click/tap instead of hover.
- The CommonJS build moved to `dist/index.cjs` (resolved automatically through `exports`).
- If you use `<Toolbar>` on its own, table actions now arrive through `onCommand` as `addRow`, `removeRow`, `addColumn`, `removeColumn` and `deleteTable`, and symbols as `insertText`.

---

## Contributing

Contributions are highly welcome! To contribute:

1. Fork this repository.
2. Make your changes in a new branch.
3. Check them locally:

   ```bash
   npm install
   npm run typecheck
   npm test
   npm run build
   ```

4. Submit a pull request, and our team will review it promptly.

---

## License

TextCrafter is licensed under the MIT License. See [LICENSE](./LICENSE) for more details.

---

TextCrafter combines rich functionality with ease of use, providing a smooth editing experience in any React or Next.js application. Happy coding!
