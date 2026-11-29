// Inline styles are written into the HTML so content looks right wherever the HTML is rendered.
// Translucent greys adapt to both light and dark backgrounds (≈ #ddd border / #f1f1f1 header on white).
export const customTable = "width: 100%; border-collapse: collapse; margin: 10px 0;";
export const tableCell = "padding: 8px; text-align: center; border: 1px solid rgba(128, 128, 128, 0.3); min-width: 80px;";
export const tableHeaderCell =
  "padding: 8px; text-align: center; border: 1px solid rgba(128, 128, 128, 0.3); min-width: 80px; background-color: rgba(128, 128, 128, 0.12); font-weight: bold;";

const BULLETS = ["disc", "circle", "square"];
const NUMBERS = ["decimal", "lower-alpha", "lower-roman"];

/** Inline style of a list. Shared by the toolbar and paste, so both produce identical lists. */
export const listStyle = (tag: "ul" | "ol", depth = 0): string =>
  `margin: ${depth === 0 ? "10px 0 10px 20px" : "4px 0 4px 20px"}; padding-left: 0; list-style-position: inside; ` +
  `list-style-type: ${(tag === "ol" ? NUMBERS : BULLETS)[depth % 3]};`;

export const listItemStyle = "margin: 4px 0; padding: 0;";

export const IMAGE_CONTAINER_CLASS = "image-container";
