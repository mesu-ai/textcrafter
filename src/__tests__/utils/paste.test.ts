import { cleanPastedHTML, isNeutralColor, textToHTML } from "../../utils/paste";
import { escapeHtml } from "../../utils/sanitize";

const parse = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
};

const WORD = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta name=Generator content="Microsoft Word 15">
<style><!-- p.MsoNormal {margin:0in 0in 8.0pt;font-size:11.0pt;font-family:"Calibri",sans-serif;} --></style></head>
<body lang=EN-US style='tab-interval:.5in'><!--StartFragment-->
<p class=MsoTitle>Report<o:p></o:p></p>
<h1>Project Update<o:p></o:p></h1>
<p class=MsoNormal>This is <b>bold</b>, <i>italic</i>, <u>underlined</u> and <span style='color:red'>red</span> text with a <a href="https://example.com">link</a>.<o:p></o:p></p>
<p class=MsoNormal><o:p>&nbsp;</o:p></p>
<p class=MsoListParagraphCxSpFirst style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>First item<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='text-indent:-.25in;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>Second item<o:p></o:p></p>
<table class=MsoTableGrid border=1 cellspacing=0 cellpadding=0 style='border-collapse:collapse;mso-yfti-tbllook:1184'>
 <tr><td width=312 valign=top style='width:233.75pt;border:solid windowtext 1.0pt'><p class=MsoNormal style='margin-bottom:0in'>Cell A<o:p></o:p></p></td>
 <td width=312 valign=top style='width:233.75pt'><p class=MsoNormal align=right style='margin-bottom:0in;text-align:right'>Cell B<o:p></o:p></p></td></tr>
</table>
<p class=MsoNormal><img width=240 height=120 src="file:///C:/Users/me/AppData/Local/Temp/msohtmlclip1/01/clip_image001.png" v:shapes="Picture_x0020_1"><o:p></o:p></p>
<!--EndFragment--></body></html>`;

const S = "font-family:Arial,sans-serif;color:#000000;background-color:transparent;font-style:normal;text-decoration:none;vertical-align:baseline;white-space:pre-wrap;";
const GDOCS = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1a2b"><h1 dir="ltr" style="line-height:1.38;margin-top:20pt;"><span style="font-size:20pt;${S}font-weight:400;">Meeting notes</span></h1><p dir="ltr" style="line-height:1.38;margin-top:0pt;"><span style="font-size:11pt;${S}font-weight:400;">Plain text with </span><span style="font-size:11pt;${S}font-weight:700;">bold words</span><span style="font-size:11pt;${S}font-weight:400;"> and </span><span style="font-size:11pt;font-family:Arial;color:#000000;font-weight:400;font-style:italic;">italic</span></p><br><ul style="margin-top:0;padding-inline-start:48px;"><li dir="ltr" aria-level="1" style="list-style-type:disc;font-size:11pt;${S}"><p dir="ltr" role="presentation" style="line-height:1.38;"><span style="font-size:11pt;${S}font-weight:400;">Item one</span></p></li><li dir="ltr" aria-level="1" style="list-style-type:disc;"><p dir="ltr" role="presentation"><span style="font-size:11pt;${S}font-weight:400;">Item two</span></p></li></ul></b><br class="Apple-interchange-newline">`;

describe("cleanPastedHTML: Word", () => {
  const stats = { droppedImages: 0 };
  const html = cleanPastedHTML(WORD, "clean", stats);
  const root = parse(html);

  it("removes Office markup and print styling", () => {
    expect(html).not.toMatch(/Mso|mso-|<o:p|font-family|font-size|\dpt|\din|windowtext|v:shapes|class="(?!image-container|table-wrapper)/);
  });

  it("keeps structure and meaningful formatting", () => {
    expect(root.querySelector("h1")?.textContent).toBe("Report"); // MsoTitle -> h1
    expect(root.querySelectorAll("h1")[1]?.textContent).toBe("Project Update");
    expect(html).toContain("<b>bold</b>");
    expect(html).toContain("<i>italic</i>");
    expect(html).toContain("<u>underlined</u>");
    expect(root.querySelector("span")?.style.color).toBe("red");
    const link = root.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://example.com");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("turns Word's fake bullet paragraphs into a real list with the editor's list style", () => {
    const list = root.querySelector("ul")!;
    expect(list).not.toBeNull();
    expect(Array.from(list.querySelectorAll("li")).map((li) => li.textContent)).toEqual(["First item", "Second item"]);
    expect(list.getAttribute("style")).toContain("list-style-type: disc");
    expect(html).not.toContain("·");
  });

  it("rebuilds tables in the editor's responsive table format", () => {
    const wrapper = root.querySelector(".table-wrapper")!;
    expect(wrapper.getAttribute("style")).toContain("overflow-x: auto");
    const cells = root.querySelectorAll("td");
    expect(Array.from(cells).map((c) => c.textContent)).toEqual(["Cell A", "Cell B"]);
    expect(cells[0].querySelector("p")).toBeNull(); // Word's <p> inside cells is unwrapped
    expect(cells[1].style.textAlign).toBe("right"); // explicit alignment kept
    expect(root.querySelector("table")!.getAttribute("style")).toContain("width: 100%");
  });

  it("keeps one empty line and drops images that only exist on the author's disk", () => {
    expect(root.querySelectorAll("p").length).toBeGreaterThanOrEqual(2);
    expect(html).not.toContain("file:");
    expect(stats.droppedImages).toBe(1);
  });
});

describe("cleanPastedHTML: Word nested and numbered lists", () => {
  const item = (level: number, marker: string, text: string) =>
    `<p class=MsoListParagraph style='mso-list:l0 level${level} lfo1'><span style='mso-list:Ignore'>${marker}<span>&nbsp;&nbsp;</span></span>${text}</p>`;

  it("nests by level and detects numbering", () => {
    const html = cleanPastedHTML(item(1, "1.", "One") + item(2, "a.", "One A") + item(2, "b.", "One B") + item(1, "2.", "Two"));
    const root = parse(html);
    const top = root.firstElementChild!;
    expect(top.localName).toBe("ol");
    expect(top.children).toHaveLength(2);
    const nested = top.children[0].querySelector("ol")!;
    expect(Array.from(nested.children).map((li) => li.textContent)).toEqual(["One A", "One B"]);
    expect(nested.getAttribute("style")).toContain("lower-alpha");
    expect(top.children[1].textContent).toBe("Two");
  });
});

describe("cleanPastedHTML: Google Docs", () => {
  const html = cleanPastedHTML(GDOCS);
  const root = parse(html);

  it("drops the Docs wrapper, ids, fonts, sizes and forced black text", () => {
    expect(html).not.toMatch(/docs-internal-guid|id=|dir=|role=|aria-level|font-family|font-size|white-space|color:/);
  });

  it("does not treat the font-weight:normal <b> wrapper as bold", () => {
    expect(root.querySelector("b")?.textContent).toBe("bold words");
    expect(root.querySelectorAll("b")).toHaveLength(1);
    expect(root.querySelector("i")?.textContent).toBe("italic");
    expect(root.querySelector("h1")?.textContent).toBe("Meeting notes");
  });

  it("keeps lists without paragraph wrappers or a trailing empty item", () => {
    const items = Array.from(root.querySelectorAll("li"));
    expect(items.map((li) => li.innerHTML)).toEqual(["Item one", "Item two"]);
  });

  it("keeps the author's blank line", () => {
    expect(html).toContain("<p><br></p>");
  });
});

describe("cleanPastedHTML: general rules", () => {
  it("returns a single plain paragraph as inline content (no paragraph split)", () => {
    expect(cleanPastedHTML('<p class="MsoNormal" style="font-size:11pt">hello <b>world</b></p>')).toBe("hello <b>world</b>");
  });

  it("is safe: no scripts, event handlers or javascript: URLs", () => {
    const html = cleanPastedHTML(
      `<div onclick="alert(1)"><script>alert(1)</script><p style="background:url(javascript:alert(1))">x<img src=x onerror="alert(1)"><a href="javascript:alert(1)">bad</a><iframe src="https://evil"></iframe></p></div>`
    );
    expect(html).not.toMatch(/script|onclick|onerror|javascript|iframe|url\(/i);
    expect(html).toContain("bad");
  });

  it("drops neutral colors but keeps colors the author chose", () => {
    const html = cleanPastedHTML(
      '<p><span style="color:#000">a</span><span style="color:rgb(51,51,51)">b</span><span style="color:white">c</span>' +
        '<span style="color:#ff0000">d</span><span style="color:rgb(0, 128, 0)">e</span><span style="background:yellow;mso-highlight:yellow">f</span><mark>g</mark></p>'
    );
    const root = parse(html);
    const spans = Array.from(root.querySelectorAll("span"));
    // "f" (Word highlight) and "g" (<mark>) share the same highlight, so they merge into one span.
    expect(spans.map((s) => s.textContent)).toEqual(["d", "e", "fg"]);
    expect(spans[2].style.backgroundColor).toBe("yellow");
  });

  it("respects an explicit 'not bold' inside bold text", () => {
    expect(cleanPastedHTML('<b>bold <span style="font-weight:normal">plain</span></b>')).toBe("<b>bold </b>plain");
  });

  it("maps CSS formatting to semantic tags", () => {
    const html = cleanPastedHTML(
      '<span style="font-weight:700">B</span><span style="font-style:italic">I</span><span style="text-decoration:underline">U</span><span style="text-decoration-line:line-through">S</span><span style="vertical-align:super">2</span>'
    );
    expect(html).toBe("<b>B</b><i>I</i><u>U</u><s>S</s><sup>2</sup>");
  });

  it("merges neighbouring runs with the same formatting", () => {
    expect(cleanPastedHTML("<b>one </b><strong>two</strong>")).toBe("<b>one two</b>");
  });

  it("collapses repeated empty paragraphs and trims them at the edges", () => {
    const html = cleanPastedHTML("<p>&nbsp;</p><p>a</p><p>&nbsp;</p><p>&nbsp;</p><p>b</p><p>&nbsp;</p>");
    expect(html).toBe("<p>a</p><p><br></p><p>b</p>");
  });

  it("keeps code block whitespace", () => {
    expect(cleanPastedHTML("<pre>  indented\n    more</pre><p>x</p>")).toBe("<pre>  indented\n    more</pre><p>x</p>");
  });

  it("converts Excel/HTML tables, keeping merged cells and header rows", () => {
    const root = parse(cleanPastedHTML('<table><thead><tr><th class=xl65>H1</th><th>H2</th></tr></thead><tbody><tr><td colspan="2" class=xl66>Both</td></tr></tbody></table>'));
    expect(root.querySelectorAll("thead th")).toHaveLength(2);
    expect(root.querySelector("td")!.getAttribute("colspan")).toBe("2");
    expect(root.querySelector("td")!.getAttribute("class")).toBeNull();
  });

  it("wraps web images in the editor's image container and keeps http(s) sources", () => {
    const root = parse(cleanPastedHTML('<p>Look <img src="https://cdn.example.com/a.png" alt="A" width="120"> here</p>'));
    const image = root.querySelector(".image-container")!;
    expect(image.getAttribute("contenteditable")).toBe("false");
    expect(image.querySelector("img")!.getAttribute("style")).toBe("width: 120px; max-width: 100%; height: auto;");
    expect(Array.from(root.children).map((c) => c.localName)).toEqual(["p", "div", "p"]);
  });

  it("cleans the editor's own copied HTML (browser adds computed styles on copy)", () => {
    expect(cleanPastedHTML('<p><span style="color: rgb(31, 35, 40); font-family: Arial; font-size: 16px;">x</span></p>')).toBe("x");
  });

  it("keeps fonts and sizes in 'keep' mode", () => {
    const html = cleanPastedHTML('<span style="font-family:Georgia;font-size:20px;color:#000">x</span>', "keep");
    expect(html).toContain("font-family: Georgia");
    expect(html).toContain("font-size: 20px");
    expect(html).not.toContain("color");
  });

  it("nests sibling lists under the previous item", () => {
    const root = parse(cleanPastedHTML("<ul><li>a</li><ul><li>b</li></ul></ul>"));
    expect(root.querySelector("ul > li > ul > li")?.textContent).toBe("b");
  });

  it("returns empty string when nothing usable remains", () => {
    expect(cleanPastedHTML("<script>x</script><style>p{}</style>")).toBe("");
  });
});

describe("isNeutralColor", () => {
  it.each(["#000", "#000000", "black", "windowtext", "rgb(0, 0, 0)", "rgba(10,10,10,1)", "#333333", "white", "#fff", "transparent", "rgba(255,0,0,0)", "hsl(0, 0%, 20%)", "auto"])(
    "%s is neutral",
    (c) => expect(isNeutralColor(c)).toBe(true)
  );
  it.each(["red", "#ff0000", "#2F5496", "rgb(0, 128, 0)", "hsl(120, 60%, 40%)", "yellow"])("%s is a real color", (c) =>
    expect(isNeutralColor(c)).toBe(false)
  );
});

describe("textToHTML", () => {
  it("turns lines into paragraphs and escapes markup", () => {
    expect(textToHTML("a<b>\n\nc", escapeHtml)).toBe("<p>a&lt;b&gt;</p><p><br></p><p>c</p>");
    expect(textToHTML("single", escapeHtml)).toBe("single");
  });
});
