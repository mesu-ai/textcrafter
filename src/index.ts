import "./styles/editor.css";
import Editor from "./components/Editor";
import Toolbar from "./components/Toolbar";

export { Editor, Toolbar };
export type { EditorProps } from "./components/Editor";
export type { ToolbarProps, EditorTheme } from "./components/Toolbar";
export type { PasteMode } from "./utils/paste";

export default Editor;
