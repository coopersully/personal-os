import { describe, expect, it } from "vitest";
import { mailDocument } from "./mail-document";

describe("the iPhone email document", () => {
  it("keeps sender styles, table layout and the original logo", () => {
    const html = mailDocument(
      '<html><body bgcolor="#fff"><style>.logo{width:64px}</style><table><tr><td><img class="logo" src="https://example.org/logo.png"></td></tr></table></body></html>',
      true,
    );
    expect(html).toContain(".logo{width:64px}");
    expect(html).toContain('<table><tr><td><img class="logo" src="https://example.org/logo.png">');
    expect(html).toContain('bgcolor="#fff"');
    expect(html).toContain("filter:invert");
  });
  it("preserves email and phone destinations only on links", () => {
    const doc = mailDocument(
      '<a href="mailto:help@example.test">Email</a><a href="tel:123">Call</a><link rel="stylesheet" href="tel:123">',
      false,
    );
    expect(doc).toContain(
      '<a href="mailto:help@example.test">Email</a><a href="tel:123">Call</a><link rel="stylesheet">',
    );
  });
  it("resolves an inline image from this message's attachments", () => {
    const images = new Map([["logo", "data:image/png;base64,AAAA"]]);
    expect(mailDocument('<img src="cid:logo"><img src="cid:missing">', false, images)).toContain(
      '<img src="data:image/png;base64,AAAA"><img>',
    );
  });
  it("retains sender dark mode and excludes scripts, navigation, forms and hidden pixels", () => {
    const html = mailDocument(
      '<style>@media(prefers-color-scheme:dark){body{color:white}}</style><meta http-equiv="refresh"><script>bad()</script><iframe>bad</iframe><img width="1" height="1" src="https://example.org/beacon"><form><a href="javascript:bad()" onclick="bad()">Hi</a></form>',
      true,
    );
    expect(html).not.toMatch(/bad|beacon|filter:invert|<form|<iframe|refresh/);
    expect(html).toContain("<a>Hi</a>");
  });
});

it("keeps authored link labels, linkifies visible URLs, and preserves hidden preheaders", () => {
  const link = `https://example.org/?id=${"a".repeat(70)}&amp;x=1`;
  const doc = mailDocument(
    `<p hidden>Preview</p><p>${link}</p><a href="${link}">View order</a><code>${link}</code>`,
    false,
  );
  expect(doc).toContain(
    `<p hidden>Preview</p><p><a href="${link}">example.org</a></p><a href="${link}">View order</a><code>${link}</code>`,
  );
});

it("adapts fixed desktop layout tables without stretching small logo cells", () => {
  const doc = mailDocument(
    '<table width="600"><tr><td width="48">Logo</td><td style="min-width:520px">Receipt</td></tr></table>',
    false,
  );
  expect(doc).toContain(
    '<table data-mail-wide="" width="600"><tr><td width="48">Logo</td><td data-mail-wide="" style="min-width:520px">Receipt</td>',
  );
});
