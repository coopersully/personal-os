import { escapeAttribute, escapeText } from "entities";
import { Parser } from "htmlparser2";
import { mailTextRuns, webLink } from "./message-links";

// Keep email presentation markup. WebKit separately disables JavaScript and document navigation.
const allowed = new Set(
  "a abbr address article aside b bdi bdo big blockquote body br caption center cite code col colgroup dd del div dl dt em figcaption figure font footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li link main mark ol p picture pre q s section small source span strike strong style sub sup table tbody td tfoot th thead tr tt u ul wbr".split(
    " ",
  ),
);
const skipped = new Set(
  "script iframe object embed template noscript svg math textarea title".split(" "),
);
const empty = new Set("br col hr img link source wbr".split(" "));
const attrs = new Set(
  "abbr align alt background bgcolor border cellpadding cellspacing class color colspan dir face height href id lang media rel role rowspan size src srcset style title valign width".split(
    " ",
  ),
);
const policy =
  "default-src 'none'; img-src https: data:; style-src 'unsafe-inline' https:; font-src https: data:; base-uri 'none'; form-action 'none'; frame-src 'none'";

export function mailDocument(source: string, dark: boolean, images?: Map<string, string>) {
  let output = "";
  let depth = 0;
  let inStyle = false;
  let literalDepth = 0;
  let anchorDepth = 0;
  let pendingText = "";
  function flushText() {
    if (!pendingText) return;
    const value = pendingText;
    pendingText = "";
    if (inStyle || literalDepth) {
      output += inStyle ? value : escapeText(value);
    } else if (anchorDepth) {
      const label = value.trim();
      const link = /^https?:\/\/\S+$/i.test(label) && webLink(label);
      output += escapeText(link ? value.replace(label, () => link.text) : value);
    } else {
      for (const run of mailTextRuns(value)) {
        const text = escapeText(run.text);
        output += run.href ? `<a href="${escapeAttribute(run.href)}">${text}</a>` : text;
      }
    }
  }
  let bodyStyle = "";
  let authoredDark = false;
  const parser = new Parser({
    onopentag(name, attributes) {
      flushText();
      if (depth || skipped.has(name)) {
        depth++;
        return;
      }
      if (!allowed.has(name)) return;
      if (name === "link" && attributes.rel?.toLowerCase() !== "stylesheet") return;
      if (name === "img" && Number(attributes.width) <= 1 && Number(attributes.height) <= 1) return;
      if (name === "a") anchorDepth++;
      if (name === "pre" || name === "code") literalDepth++;
      let properties = "hidden" in attributes ? " hidden" : "";
      if (/^(table|td|th|div)$/.test(name)) {
        const fixedWidth =
          /(?:^|;)\s*(?:min-)?width\s*:\s*(\d+(?:\.\d+)?)px/i.exec(attributes.style ?? "")?.[1] ??
          (/^\d+(?:px)?$/i.test(attributes.width ?? "") ? attributes.width : undefined);
        if (fixedWidth && Number.parseFloat(fixedWidth) >= 320) properties += ' data-mail-wide=""';
      }
      for (const [key, value] of Object.entries(attributes)) {
        if (!attrs.has(key)) continue;
        if (key === "href" || key === "background") {
          const link = key === "href" && name === "a";
          if (!(link ? /^(?:https?:\/\/|mailto:|tel:)/i : /^https?:\/\//i).test(value)) continue;
        }
        const resolved =
          key === "src" && value.toLowerCase().startsWith("cid:")
            ? images?.get(value.slice(4))
            : value;
        if (resolved) properties += ` ${key}="${escapeAttribute(resolved)}"`;
      }
      if (name === "body") {
        bodyStyle = properties;
        return;
      }
      inStyle = name === "style";
      output += `<${name}${properties}>`;
    },
    ontext(text) {
      if (depth) return;
      if (inStyle && /prefers-color-scheme\s*:\s*dark/i.test(text)) authoredDark = true;
      pendingText += text;
    },
    onclosetag(name) {
      flushText();
      if (depth) {
        depth--;
        return;
      }
      if (name === "a") anchorDepth--;
      if (name === "pre" || name === "code") literalDepth--;
      if (name === "style") inStyle = false;
      if (allowed.has(name) && !empty.has(name) && name !== "body") output += `</${name}>`;
    },
  });
  parser.end(source);
  flushText();
  const adapt = dark && !authoredDark;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
html{background:${adapt ? "#171719" : "#fff"};overflow-wrap:anywhere}
body{margin:0;background:white;color:black;font:16px -apple-system,sans-serif}
img,table{max-width:100%}img{object-fit:contain}pre{white-space:pre-wrap}[hidden]{display:none!important}
@media(max-width:600px){table[width],img[width]{max-width:100%!important}img[width]:not([height="1"]){height:auto}[data-mail-wide]{width:100%!important;min-width:0!important;box-sizing:border-box}}
${adapt ? "body{filter:invert(.93) hue-rotate(180deg)}img,picture{filter:invert(1) hue-rotate(180deg)}picture img{filter:none}" : ""}
</style></head><body${bodyStyle}>${output}</body></html>`;
}
