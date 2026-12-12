import { describe, expect, it } from "vitest";
import { mailDocument } from "./mail-document";
import { mailParagraphs } from "./message-content";

/**
 * One hostile message read by both Mail renderers (NOH-151): the iPhone WebKit document
 * (`mailDocument`) and the native and browser text renderer (`mailParagraphs`, which
 * `MailMessageText` draws). Each must drop scripts, event handlers, script URLs, embedded
 * frames, forms, refreshes and remote tracking content while keeping what the reader reads.
 */
const hostile = [
  "<html><head>",
  '<meta http-equiv="refresh" content="0;url=https://tracker.example/refresh">',
  '<link rel="preload" href="https://tracker.example/preload.css">',
  "<script>steal(document.cookie)</script>",
  "</head>",
  '<body onload="steal()" background="javascript:steal()">',
  '<p onclick="steal()" onmouseover="steal()">Your receipt is ready.</p>',
  '<a href="javascript:steal()" onfocus="steal()">Open receipt</a>',
  '<a href="https://shop.example/orders/1" target="_blank">View order</a>',
  '<img src="https://tracker.example/open.gif" width="1" height="1">',
  '<img src="https://tracker.example/zero.gif" width="0" height="0" alt="">',
  '<img src="https://shop.example/logo.png" onerror="steal()" alt="Shop">',
  '<iframe src="https://tracker.example/frame"></iframe>',
  '<object data="https://tracker.example/flash"></object>',
  '<embed src="https://tracker.example/embed">',
  '<svg onload="steal()"><script>steal()</script></svg>',
  '<form action="https://tracker.example/collect"><input name="card"></form>',
  "<noscript>steal()</noscript>",
  "<template><img src=x onerror=steal()></template>",
  "</body></html>",
].join("");

describe("the iPhone document renderer", () => {
  const html = mailDocument(hostile, false);
  const body = html.slice(html.indexOf("<body"));

  it("strips scripts, event handlers and script URLs", () => {
    expect(html).not.toMatch(/steal|<script|javascript:/i);
    expect(body).not.toMatch(/\son[a-z]+=/i);
  });

  it("strips frames, plugins, forms, refreshes and remote tracking content", () => {
    expect(html).not.toMatch(/tracker\.example/);
    expect(html).not.toMatch(/<(?:iframe|object|embed|svg|form|input|noscript|template)\b/i);
    expect(html).not.toMatch(/http-equiv="refresh"/i);
    // The document refuses scripts, frames, forms and referrers even if markup slipped past.
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("frame-src 'none'");
    expect(html).toContain("form-action 'none'");
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
  });

  it("keeps the readable message, safe links and real images", () => {
    expect(body).toContain("<p>Your receipt is ready.</p>");
    expect(body).toContain("<a>Open receipt</a>");
    expect(body).toContain('<a href="https://shop.example/orders/1">View order</a>');
    expect(body).toContain('<img src="https://shop.example/logo.png" alt="Shop">');
  });
});

describe("the text renderer", () => {
  const paragraphs = mailParagraphs(hostile, true);
  const runs = paragraphs.flatMap((paragraph) => paragraph.runs);
  const text = runs.map((run) => run.text).join(" ");

  it("strips scripts, handlers, script URLs and every remote resource", () => {
    expect(text).not.toMatch(/steal|tracker|cookie/);
    expect(runs.every((run) => !run.href || /^https:\/\/shop\.example\//.test(run.href))).toBe(
      true,
    );
    expect(JSON.stringify(paragraphs)).not.toMatch(/tracker\.example|javascript:|steal/);
  });

  it("keeps the readable message, the safe link and the image label", () => {
    expect(text).toContain("Your receipt is ready.");
    expect(runs.find((run) => run.text === "Open receipt")?.href).toBeUndefined();
    expect(runs.find((run) => run.text === "View order")?.href).toBe(
      "https://shop.example/orders/1",
    );
    expect(text).toContain("Shop");
  });
});
