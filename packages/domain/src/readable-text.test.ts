import { describe, expect, it } from "vitest";
import { htmlToPlainText, readableText } from "./readable-text.js";

describe("readable text", () => {
  it("turns HTML notes into lines of text", () => {
    expect(
      readableText('<p>Bring&nbsp;the <b>deck</b>.</p>Room&#39;s open<br><a href="x">Map</a>'),
    ).toBe("Bring the deck .\nRoom's open\nMap");
    expect(htmlToPlainText("<style>p{}</style><!-- hi -->One<br/>Two")).toBe("One\nTwo");
  });

  it("decodes leftover entities in plain text and drops invisible padding", () => {
    expect(readableText("It&rsquo;s ready &amp; waiting &zwnj;\u200b&#8199;")).toBe(
      "It’s ready & waiting",
    );
    expect(readableText("x &#x1F600; &#99999999; &unknown;")).toBe("x 😀 &#99999999; &unknown;");
  });

  it("leaves ordinary text alone, including a less-than sign", () => {
    const text = "If a < b and c > d,\n\n  keep  the spacing";
    expect(readableText(text)).toBe(text);
  });
});
