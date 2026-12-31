import type { useTheme } from "../../../theme";
import { withAlpha, workspaceColor } from "../../../theme";
import { indentWidth, space, textStyles } from "../block-look";
import { codeColors } from "../code-colors";
import { monospace } from "../inline-text";

const type = (style: { [key: string]: unknown }) =>
  Object.entries(style)
    .map(([name, value]) => {
      const css = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
      return `${css}:${typeof value === "number" ? `${value}px` : value}`;
    })
    .join(";");
const kinds = ["heading1", "heading2", "heading3", "quote"] as const;
const room = (kind: Parameters<typeof space>[0]) => {
  const [above, below] = space(kind);
  return `padding-top:${above}px;padding-bottom:${below}px`;
};

/** The page’s look, in the same sizes and colors the iPhone draws its lines with. */
export function pageStyle(t: ReturnType<typeof useTheme>) {
  const notes = workspaceColor(t, "notes");
  const soft = withAlpha(t.ink, 0.32);
  return `
.note-page{outline:none;color:${t.ink};caret-color:${notes};font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;${type(textStyles.body)};overflow-wrap:anywhere}
.note-page ::selection{background:${withAlpha(t.notes, t.dark ? 0.45 : 0.24)}}
.note-line,.note-object{position:relative}
.note-line{display:flex;align-items:flex-start;padding-left:calc(var(--indent,0)*${indentWidth}px);${room("text")}}
.note-line[data-hidden],.note-object[data-hidden]{display:none}
.note-words{flex:1;min-width:0;min-height:1em}
.note-lead{appearance:none;background:none;border:0;padding:0;margin:0;font:inherit;color:inherit;display:none;flex:none;height:27px;min-width:${indentWidth}px;align-items:center;justify-content:center;user-select:none;-webkit-user-select:none;position:relative}
[data-kind=bullet]>.note-lead,[data-kind=number]>.note-lead,[data-kind=todo]>.note-lead,[data-kind=toggle]>.note-lead{display:flex}
[data-kind=bullet]>.note-lead::before{content:"";box-sizing:border-box;width:6px;height:6px;border-radius:3px;background:currentColor}
[data-kind=bullet][data-ring="1"]>.note-lead::before{background:none;border:1.5px solid}
[data-kind=number]>.note-lead{padding-right:6px;font-variant-numeric:tabular-nums}
[data-kind=number]>.note-lead::before{content:var(--number)}
[data-kind=todo]>.note-lead,[data-kind=toggle]>.note-lead{cursor:pointer}
[data-kind=todo]>.note-lead{min-width:${indentWidth + 4}px;justify-content:flex-start}
[data-kind=todo]>.note-lead::before{content:"";box-sizing:border-box;width:22px;height:22px;border-radius:7px;border:2px solid ${withAlpha(t.ink, 0.28)};transition:background-color .15s,transform .15s}
[data-kind=todo][data-checked=true]>.note-lead::before{border:0;background:${t.notes}}
[data-kind=todo][data-checked=true]>.note-lead::after{content:"";position:absolute;left:8px;top:7px;width:4.5px;height:9px;border:solid ${t.white};border-width:0 2px 2px 0;transform:rotate(42deg)}
[data-kind=todo][data-checked=true]>.note-words{color:${t.secondary};text-decoration:line-through}
[data-kind=toggle]>.note-lead::before{content:"";width:6px;height:6px;border:solid ${t.secondary};border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg);transition:transform .15s}
[data-kind=toggle][data-folded]>.note-lead::before{transform:translateX(-2px) rotate(-45deg)}
.note-lead::after{pointer-events:none}
${kinds.map((kind) => `[data-kind=${kind}]>.note-words{${type(textStyles[kind])}}[data-kind=${kind}]{${room(kind)}}`).join("\n")}
[data-kind=quote]{padding-left:calc((var(--indent,0) + 1)*${indentWidth}px)}
[data-kind=quote]>.note-words{color:${notes}}
.note-line[data-hint]>.note-words{position:relative}
.note-line[data-hint]::after{content:attr(data-hint);position:absolute;color:${soft};pointer-events:none;font:inherit;left:calc(var(--indent,0)*${indentWidth}px)}
${kinds.map((kind) => `[data-kind=${kind}][data-hint]::after{${type(textStyles[kind])}}`).join("\n")}
[data-kind=quote][data-hint]::after{left:calc((var(--indent,0) + 1)*${indentWidth}px)}
[data-kind=bullet][data-hint]::after,[data-kind=number][data-hint]::after,[data-kind=toggle][data-hint]::after{left:calc((var(--indent,0) + 1)*${indentWidth}px)}
[data-kind=todo][data-hint]::after{left:calc(var(--indent,0)*${indentWidth}px + ${indentWidth + 4}px)}
.note-words strong{font-weight:700}
.note-words a{color:inherit;font-weight:500;text-decoration:underline ${notes};text-underline-offset:3px;cursor:pointer}
.note-words strong a,.note-words a strong{font-weight:700}
.note-words :is(code,kbd){font-family:${monospace};font-size:.88em;background:${withAlpha(t.ink, 0.07)};border-radius:5px;padding:1px 4px;text-decoration:inherit}
.note-words mark{color:inherit;background:${withAlpha(t.notes, t.dark ? 0.5 : 0.22)};border-radius:3px}
.note-words :is(sub,sup){font-size:12px;line-height:0}
[data-kind=code]{padding-top:8px;padding-bottom:8px}
.note-box{flex:1;min-width:0;border-radius:14px;background:${t.surface};padding:12px 14px 6px}
.note-code{margin:0;white-space:pre-wrap;font-family:${monospace};font-size:14px;line-height:21px;tab-size:2}
.note-code code{font:inherit;display:block;min-height:21px}
${Object.entries(codeColors(t))
  .map(([tone, color]) => `.note-code [data-tone=${tone}]{color:${color}}`)
  .join("\n")}
.note-foot{user-select:none;-webkit-user-select:none}
[data-picked]::before{content:"";position:absolute;inset:1px -8px;border-radius:7px;background:${withAlpha(t.notes, 0.16)};pointer-events:none}
[data-kind^=heading][data-picked]::before{top:20px}
.note-object.ProseMirror-selectednode{background:${withAlpha(t.notes, 0.16)};border-radius:8px}
.note-picking{caret-color:transparent}
.note-picking ::selection{background:transparent}
@media (prefers-reduced-motion:reduce){.note-lead::before{transition:none!important}}
`;
}
