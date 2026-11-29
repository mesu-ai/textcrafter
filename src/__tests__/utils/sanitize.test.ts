import { escapeHtml, normalizeLinkUrl, sanitizeUrl } from "../../utils/sanitize";

describe("sanitizeUrl", () => {
  it.each(["https://example.com", "http://a.b/c?d=1", "mailto:a@b.c", "tel:+123", "/relative", "#anchor", "//cdn.x/y.png"])(
    "allows %s",
    (url) => expect(sanitizeUrl(url)).toBe(url)
  );

  it.each(["javascript:alert(1)", " JaVaScRiPt:alert(1)", "java\tscript:alert(1)", "vbscript:x", "data:text/html,<script>"])(
    "blocks %s",
    (url) => expect(sanitizeUrl(url)).toBeNull()
  );

  it("allows data images only when asked", () => {
    const png = "data:image/png;base64,AAAA";
    expect(sanitizeUrl(png)).toBeNull();
    expect(sanitizeUrl(png, { allowDataImage: true })).toBe(png);
    expect(sanitizeUrl("data:text/html;base64,AAAA", { allowDataImage: true })).toBeNull();
  });

  it("returns null for empty input", () => {
    expect(sanitizeUrl("   ")).toBeNull();
  });
});

describe("normalizeLinkUrl", () => {
  it("adds https:// to bare domains", () => {
    expect(normalizeLinkUrl("example.com/path")).toBe("https://example.com/path");
    expect(normalizeLinkUrl("www.example.com")).toBe("https://www.example.com");
    expect(normalizeLinkUrl("localhost:3000")).toBe("http://localhost:3000");
  });

  it("turns emails into mailto links", () => {
    expect(normalizeLinkUrl("me@example.com")).toBe("mailto:me@example.com");
  });

  it("keeps safe URLs and blocks unsafe ones", () => {
    expect(normalizeLinkUrl("https://x.y")).toBe("https://x.y");
    expect(normalizeLinkUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeLinkUrl("")).toBeNull();
  });
});

describe("escapeHtml", () => {
  it("escapes markup and quotes", () => {
    expect(escapeHtml(`"><img src=x onerror='a'>&`)).toBe("&quot;&gt;&lt;img src=x onerror=&#39;a&#39;&gt;&amp;");
  });
});
