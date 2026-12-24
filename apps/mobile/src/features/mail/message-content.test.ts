import { describe, expect, it } from "vitest";
import { decodeMailPreview, mailParagraphs, readableMail } from "./message-content";

describe("mail display content", () => {
  it("tells an email with nothing to read from one that is only a picture", () => {
    expect(readableMail("", '<div dir="ltr"><br></div>')).toBe("blank");
    expect(readableMail(" \n")).toBe("blank");
    expect(
      readableMail("", '<p>&nbsp;</p><img src="https://t.example/o" width="1" height="1">'),
    ).toBe("blank");
    expect(readableMail("", '<img src="cid:photo">')).toBe("html");
    expect(readableMail("", '<div style="background:url(https://a.example/p.png)"></div>')).toBe(
      "html",
    );
    expect(
      readableMail(
        "",
        '<style>.p{height:9px;background-image:url(https://a.example/p.png)}</style><div class="p"></div>',
      ),
    ).toBe("html");
    expect(readableMail("See attached")).toBe("text");
    expect(readableMail('<img src="cid:photo">')).toBe("text");
  });

  it("falls back to the plain text when the HTML is empty", () => {
    expect(readableMail("Please confirm by Friday", "<div><br></div>")).toBe("text");
  });

  it("reads Gmail preview entities without interpreting escaped markup as active content", () => {
    expect(decodeMailPreview("You&#39;ve got&nbsp;a &ldquo;receipt&rdquo; &#x1f4e8;")).toBe(
      "You've got a “receipt” 📨",
    );
    expect(decodeMailPreview("<b>Today</b> &amp; tomorrow")).toBe("Today & tomorrow");
    expect(decodeMailPreview("&lt;b&gt;code&lt;/b&gt;")).toBe("<b>code</b>");
    expect(mailParagraphs("Hello <alex@example.org>\n\n2 < 4")).toEqual([
      { kind: "body", runs: [{ text: "Hello <alex@example.org>\n\n2 < 4" }] },
    ]);
  });

  it("removes newsletter preheader padding, leaked CSS and hard wraps from legacy provider text", () => {
    const filler = " ‌ ".repeat(32);
    expect(decodeMailPreview(`Here are the details.${filler}Next item 👩‍💻`)).toBe(
      "Here are the details. Next item 👩‍💻",
    );
    expect(decodeMailPreview("<p>می‌خواهم 👩‍💻</p>")).toBe("می‌خواهم 👩‍💻");
    expect(
      mailParagraphs(
        `Here are the details. body, table, td { font-family: Arial,\nsans-serif !important; }${filler}\n\nSoFi\n\n--------------------\nBiweekly\nVOO recurring order coming up\n--------------------\n\nHi Cooper,`,
      ),
    ).toEqual([
      { kind: "body", runs: [{ text: "Here are the details." }] },
      { kind: "body", runs: [{ text: "SoFi" }] },
      { kind: "heading", runs: [{ text: "Biweekly VOO recurring order coming up" }] },
      { kind: "body", runs: [{ text: "Hi Cooper," }] },
    ]);
  });

  it("retains CSS in technical mail, code samples, ordinary braces, and non-newsletter line breaks", () => {
    const technical = "Here is the CSS:\nbody { color: red; }\nUse {name} here.";
    expect(mailParagraphs(technical)[0]?.runs[0]?.text).toBe(technical);
    const fenced = "--------------------\n```css\ntd { padding: 3px; }\n```\n--------------------";
    expect(mailParagraphs(fenced)[0]?.runs[0]?.text).toBe(fenced);
    expect(
      decodeMailPreview(
        "Your mail. td, th { padding: 3px; line-height: 20px }\n--------\nHi {friend}\n--------",
      ),
    ).toBe("Your mail. Hi {friend}");
    expect(decodeMailPreview("--------\nbody { name: Cooper }\n--------")).toBe(
      "body { name: Cooper }",
    );
  });

  it("retains newsletter headings, emphasis, lists, line breaks, table values and explicit web links", () => {
    const blocks = mailParagraphs(`<!doctype html><html><body>
      <h2>Your order</h2><p>Thanks, <strong>Alex</strong>.<br><a href="https://example.org/order">View order</a></p>
      <table><tr><td>Total</td><td>$22</td></tr></table><ol start="3"><li>Pack<li>Deliver</ol>
      <blockquote>Yesterday’s note</blockquote><pre>  source\n  line</pre></body></html>`);
    expect(blocks.map((p) => p.runs.map((r) => r.text).join(""))).toEqual([
      "Your order",
      "Thanks, Alex.\nView order",
      "Total  $22",
      "3. Pack",
      "4. Deliver",
      "Yesterday’s note",
      "  source\n  line",
    ]);
    expect(blocks.map((b) => b.kind)).toEqual([
      "heading",
      "body",
      "body",
      "body",
      "body",
      "quote",
      "pre",
    ]);
    expect(blocks[1]?.runs).toContainEqual(expect.objectContaining({ text: "Alex", bold: true }));
    expect(blocks[1]?.runs).toContainEqual(
      expect.objectContaining({ text: "View order", href: "https://example.org/order" }),
    );
  });

  it("drops scripts, hidden previews and external resources, preserving visible link and image labels", () => {
    const blocks = mailParagraphs(`<html><head><title>hidden title</title><style>css</style></head>
      <script>code</script><div style="display:none"><p>preheader</p></div><p hidden>secret</p>
      <iframe src="https://example.test/tracker">hidden frame</iframe><img src="https://example.test/pixel">
      <p><img alt="Logo" src="cid:logo"> <a href="javascript:alert(1)">Tap</a> <a href="/relative">More</a></p></html>`);
    expect(blocks.flatMap((p) => p.runs.map((r) => r.text))).toEqual(["Logo Tap More"]);
    expect(blocks[0]?.runs.every((r) => !r.href)).toBe(true);
    expect(mailParagraphs("<p>\n</p><img src='https://example.test/track'>")).toEqual([]);
  });
});

it("shortens long URLs while preserving destinations and surrounding punctuation", () => {
  const url = `https://example.org/action?token=${"a".repeat(70)}&id=7`;
  expect(mailParagraphs(`Details (${url}).\nSee https://example.org/a_(b).`)[0]?.runs).toEqual([
    { text: "Details (" },
    { text: "example.org", href: url },
    { text: ").\nSee " },
    { text: "https://example.org/a_(b)", href: "https://example.org/a_(b)" },
    { text: "." },
  ]);
});

it("uses action and Markdown labels in plain mail and keeps receipt fields distinct", () => {
  const url = "https://tracking.example.org/receipt";
  expect(
    mailParagraphs(`See [December receipt](${url}) or View activity ( ${url} ).`)[0]?.runs,
  ).toEqual([
    { text: "See " },
    { text: "December receipt", href: url },
    { text: " or " },
    { text: "View activity", href: url },
    { text: "." },
  ]);
  expect(
    mailParagraphs(
      "--------\nOrder\n--------\n\nAmount: $5\nFrequency: Every two weeks\nstarting today",
    ).map((p) => p.runs[0]?.text),
  ).toEqual(["Order", "Amount: $5", "Frequency: Every two weeks starting today"]);
});

it("retains list numbering, emphasis and readable text for malformed newsletter links", () => {
  const blocks = mailParagraphs(
    '<ol start="bad"><li><em>First</em></li></ol><ul><li>Next</li></ul><p><a href="https://[">Broken link</a></p>',
    true,
  );
  expect(blocks.map((p) => p.runs.map((r) => r.text).join(""))).toEqual([
    "1. First",
    "• Next",
    "Broken link",
  ]);
  expect(blocks[0]?.runs).toContainEqual(expect.objectContaining({ italic: true, text: "First" }));
  expect(blocks.at(-1)?.runs[0]?.href).toBeUndefined();
  expect(
    mailParagraphs(
      "--------\nReceipt\n--------\n- Paid\n1. Download\nhttps://example.org/invoice",
    ).map((p) => p.runs[0]?.text),
  ).toEqual(["Receipt", "- Paid", "1. Download", "https://example.org/invoice"]);
});

it("leaves malformed and credential-bearing addresses as text while preserving the next valid link", () => {
  const text =
    "Ignore https://name:password@example.org/ and https://bad:invalid. Open https://example.org/";
  const runs = mailParagraphs(text)[0]?.runs;
  expect(runs?.map((r) => r.text).join("")).toBe(text);
  expect(runs?.filter((r) => r.href).map((r) => r.href)).toEqual(["https://example.org/"]);
});
