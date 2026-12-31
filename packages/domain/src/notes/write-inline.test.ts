import { describe, expect, it } from "vitest";
import { type InlineSpan, parseInline } from "./inline.js";
import { writeInline } from "./write-inline.js";

const words = (spans: readonly InlineSpan[]) => spans.map(({ text }) => text).join("");

describe("writing inline Markdown", () => {
  it("gives back what was written, for the marks people use", () => {
    for (const source of [
      "plain words",
      "a **bold** and *slanted* word",
      "***both***",
      "*a **b** c*",
      "**a *b* c**",
      "in**si**de",
      "~~gone~~ and `code` and ``a ` b``",
      "[The *shortlist*](nohmi:page/11111111-1111-4111-8111-111111111111) has prices",
      "[](nohmi:page/11111111-1111-4111-8111-111111111111)",
      "see https://example.com/a_b_c now",
      "<u>under</u> <mark>lit</mark> H<sub>2</sub>O",
      "snake_case_name and 2 * 3 * 4",
      "line\nbreak",
    ])
      expect(writeInline(parseInline(source))).toBe(source);
  });
  it("keeps typed marks as words", () => {
    for (const text of ["2*3*4", "*not slanted*", "a\\b", "[x](y)", "`tick", "<u>x</u>"])
      expect(parseInline(writeInline([{ text }]))).toEqual([{ text }]);
  });
  it("keeps what stands right beside a link or an address", () => {
    const page = "nohmi:page/11111111-1111-4111-8111-111111111111";
    expect(writeInline([{ text: "Wow!" }, { text: "Lisbon", href: page }])).toBe(
      `Wow\\![Lisbon](${page})`,
    );
    for (const text of [
      "see https://x.y/a[1]",
      "https://x.y/a_",
      "https://x.y/a\\b*",
      "(https://x.y)",
    ]) {
      const once = writeInline([{ text }]);
      expect(words(parseInline(once))).toBe(text);
      // Written again and again it stays the same.
      expect(writeInline(parseInline(once))).toBe(once);
    }
  });
  it("moves spaces out of bold", () => {
    expect(writeInline([{ text: "a" }, { text: " b ", bold: true }, { text: "c" }])).toBe(
      "a **b** c",
    );
  });
  it("never changes a letter, whatever the marks", () => {
    let seed = 7;
    const next = (most: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % most;
    };
    const bits = [
      "a",
      "bc ",
      " ",
      "*",
      "_",
      "~~",
      "`",
      "é",
      "[",
      "](",
      ")",
      "\\",
      "<u>",
      "\n",
      "x y",
      "!",
      "https://x.y/a",
      " http://q.r/s_t*",
      "<br>",
      ">",
      ".",
    ];
    let dropped = 0;
    for (let round = 0; round < 6000; round += 1) {
      const spans = Array.from({ length: 1 + next(5) }, (): InlineSpan => {
        const text = Array.from({ length: 1 + next(3) }, () => bits[next(bits.length)]).join("");
        const pick = next(9);
        return {
          text,
          ...((pick === 1 || pick === 5) && { bold: true as const }),
          ...((pick === 2 || pick === 5) && { italic: true as const }),
          ...(pick === 3 && { strike: true as const }),
          ...(pick === 4 && { code: true as const }),
          ...(pick === 6 && { href: "https://a.b/c" }),
          ...(pick === 8 && { text: "nohmi:page/1", href: "nohmi:page/1" }),
          ...(pick === 7 && { mark: true as const }),
        };
      });
      const back = parseInline(writeInline(spans));
      expect(words(back), JSON.stringify(spans)).toBe(words(spans));
      if (back.some(({ bold }) => bold) !== spans.some(({ bold, text }) => bold && text.trim()))
        dropped += 1;
    }
    expect(dropped).toBeLessThan(400);
  });
});
