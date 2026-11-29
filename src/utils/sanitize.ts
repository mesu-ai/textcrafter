const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Escape text for safe use inside HTML text or a quoted attribute. */
export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);

const SAFE_SCHEMES = new Set(["http", "https", "mailto", "tel"]);
const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml);/i;

/**
 * Returns the URL if it is safe to put in `href`/`src`, otherwise `null`.
 * Blocks `javascript:`, `vbscript:`, `data:` (except images when allowed) and other schemes.
 */
export const sanitizeUrl = (
  raw: string,
  { allowDataImage = false }: { allowDataImage?: boolean } = {}
): string | null => {
  const url = raw.trim();
  if (!url) return null;

  // Browsers ignore control characters and whitespace inside the scheme ("java\tscript:").
  const compact = url.replace(/[\u0000- \u007F]+/g, "");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact)?.[1]?.toLowerCase();

  if (!scheme) return url; // relative, root-relative, anchor or protocol-relative URL
  if (SAFE_SCHEMES.has(scheme)) return url;
  if (allowDataImage && scheme === "data" && DATA_IMAGE.test(compact)) return url;
  return null;
};

/** Like `sanitizeUrl`, but turns "example.com" into "https://example.com" and emails into mailto links. */
export const normalizeLinkUrl = (raw: string): string | null => {
  const url = raw.trim();
  if (!url) return null;
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(url)) return `mailto:${url}`;
  if (/^(localhost|(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+)(:\d+)?([/?#]|$)/i.test(url)) {
    return sanitizeUrl(`${url.startsWith("localhost") ? "http" : "https"}://${url}`);
  }
  return sanitizeUrl(url);
};
