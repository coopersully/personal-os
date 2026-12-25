import type { NoteExample } from "@personal-os/domain";

/**
 * What the frame an example runs in may do. It has no network at all: nothing it draws, loads or
 * asks for leaves the device. `webrtc` closes the one channel the other rules do not cover.
 */
export const examplePolicy = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "media-src data: blob:",
  "form-action 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "webrtc 'block'",
].join("; ");

/** What the frame reports back. Anything else it posts is ignored. */
export type ExampleMessage =
  | { type: "log"; level: "log" | "warn" | "error"; text: string }
  | { type: "height"; height: number };
const mark = "nohmi-example";
const longestLine = 2_000;

export function readExampleMessage(data: unknown): ExampleMessage | null {
  let value = data;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || (value as { from?: unknown }).from !== mark)
    return null;
  const { type, level, text, height } = value as Record<string, unknown>;
  if (type === "height" && typeof height === "number" && Number.isFinite(height))
    return { type, height: Math.max(0, Math.min(height, 4_000)) };
  if (type === "log" && typeof text === "string")
    return {
      type,
      level: level === "warn" || level === "error" ? level : "log",
      text: text.slice(0, longestLine),
    };
  return null;
}

/** Sends `console` and errors to the page, and says how tall the result is. */
const reporter = `(() => {
  const send = (message) => {
    const data = { from: ${JSON.stringify(mark)}, ...message };
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(data));
    else parent.postMessage(data, "*");
  };
  const show = (value) => {
    if (typeof value === "string") return value;
    if (value instanceof Error) return String(value);
    try { return JSON.stringify(value, null, 2) ?? String(value); } catch { return String(value); }
  };
  let sent = 0;
  const log = (level, values) => {
    sent += 1;
    if (sent > 200) return;
    send({ type: "log", level, text: values.map(show).join(" ").slice(0, ${longestLine}) });
  };
  for (const [name, level] of [["log", "log"], ["info", "log"], ["debug", "log"], ["warn", "warn"], ["error", "error"]])
    console[name] = (...values) => log(level, values);
  addEventListener("error", (event) => log("error", [event.message]));
  addEventListener("unhandledrejection", (event) => log("error", [event.reason]));
  addEventListener("DOMContentLoaded", () => {
    const measure = () => send({ type: "height", height: document.documentElement.scrollHeight });
    new ResizeObserver(measure).observe(document.body);
    measure();
  });
})();`;

/** Code can hold the tag that would close it, so that tag is written another way. */
const inScript = (code: string) => code.replace(/<(?=\/script|!--)/gi, "\\x3C");
const inStyle = (code: string) => code.replace(/<(?=\/style)/gi, "\\3C ");

/** One document from an example's HTML, CSS and scripts, with its rules before any of them. */
export function exampleDocument(example: NoteExample, withoutTypes: (code: string) => string) {
  const parts = { html: "", css: "", script: "" };
  for (const { language, text } of example) {
    if (language === "html") parts.html += `${text}\n`;
    else if (language === "css") parts.css += `<style>\n${inStyle(text)}\n</style>\n`;
    else {
      const code = language === "ts" ? withoutTypes(text) : text;
      parts.script += `<script>\n${inScript(code)}\n</script>\n`;
    }
  }
  // Only the inside of a whole page is used, so its own head can't come before the rules.
  const html = parts.html
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${examplePolicy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<script>${reporter}</script>
<style>body { margin: 16px; font: 16px/1.5 system-ui, sans-serif; background: #fff; color: #202024; }</style>
${parts.css}</head>
<body>
${html}
${parts.script}</body>
</html>`;
}

/** Builds the document an example runs in. A mistake in its TypeScript is said in words. */
export async function buildExample(
  example: NoteExample,
): Promise<{ html: string } | { problem: string }> {
  try {
    // Loaded for the first TypeScript example and never before it.
    const sucrase = example.some(({ language }) => language === "ts")
      ? await import("sucrase")
      : null;
    return {
      html: exampleDocument(
        example,
        (code) => sucrase?.transform(code, { transforms: ["typescript"] }).code ?? code,
      ),
    };
  } catch (error) {
    return { problem: error instanceof Error ? error.message : "This code could not be read." };
  }
}
