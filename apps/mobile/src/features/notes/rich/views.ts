import { type NoteBlock, plainInline } from "@personal-os/domain";
import type { Node } from "prosemirror-model";
import type { Decoration, NodeView, NodeViewConstructor } from "prosemirror-view";
import { blockFrom } from "./convert";
import type { LineAttrs } from "./schema";

/** A place on the page that React draws into: a record, a table, or what is under code. */
export type Island = { key: string; dom: HTMLElement; block: NoteBlock };
export type ViewHost = {
  check: (id: string) => void;
  fold: (id: string) => void;
  readOnly: () => boolean;
  /** What a record is called now. */
  title: (href: string) => string | undefined;
  islands: { add: (island: Island) => void; drop: (key: string) => void };
  mentions: Set<() => void>;
};

const element = (tag: string, className: string, inside: HTMLElement[] = []) => {
  const made = document.createElement(tag);
  made.className = className;
  made.append(...inside);
  return made;
};
const isFolded = (decorations: readonly Decoration[]) =>
  decorations.some(({ spec }) => (spec as { folded?: boolean }).folded);
let keys = 0;
const newKey = () => {
  keys += 1;
  return `island${keys}`;
};

/** One line. Its lead, a bullet, a number, a box or an arrow, is drawn beside the words. */
class LineView implements NodeView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement;
  private readonly lead: HTMLElement;
  constructor(
    private node: Node,
    decorations: readonly Decoration[],
    host: ViewHost,
  ) {
    const { kind } = node.attrs as LineAttrs;
    const button = kind === "todo" || kind === "toggle";
    this.lead = element(button ? "button" : "span", "note-lead");
    this.lead.contentEditable = "false";
    if (button) {
      this.lead.setAttribute("type", "button");
      this.lead.tabIndex = -1;
      // A press on the box must not move the caret out of the line being written.
      this.lead.addEventListener("mousedown", (event) => event.preventDefault());
      this.lead.addEventListener("click", () =>
        (kind === "todo" ? host.check : host.fold)(this.node.attrs.id),
      );
    } else if (kind !== "number") this.lead.ariaHidden = "true";
    this.contentDOM = element("div", "note-words");
    this.dom = element("div", "note-line", [this.lead, this.contentDOM]);
    if (kind === "todo") this.lead.setAttribute("aria-disabled", String(host.readOnly()));
    this.draw(decorations);
  }
  private draw(decorations: readonly Decoration[]) {
    const { id, kind, indent, level, checked } = this.node.attrs as LineAttrs;
    this.dom.dataset.block = id;
    this.dom.dataset.kind = kind === "heading" ? `heading${level}` : kind;
    this.dom.dataset.ring = String(indent % 2);
    this.dom.dataset.checked = String(kind === "todo" && checked);
    this.dom.style.setProperty("--indent", String(indent));
    if (kind === "heading") {
      this.contentDOM.setAttribute("role", "heading");
      this.contentDOM.setAttribute("aria-level", String(level + 1));
    }
    if (kind !== "todo" && kind !== "toggle") return;
    const words = plainInline((blockFrom(this.node) as { text: string }).text);
    if (kind === "todo") {
      this.lead.setAttribute("role", "checkbox");
      this.lead.setAttribute("aria-checked", String(checked));
      this.lead.setAttribute("aria-label", words || "To-do");
    } else {
      const folded = isFolded(decorations);
      this.lead.setAttribute("aria-expanded", String(!folded));
      this.lead.setAttribute("aria-label", `${folded ? "Open" : "Fold"} ${words || "section"}`);
    }
  }
  update(node: Node, decorations: readonly Decoration[]) {
    if (node.type !== this.node.type || node.attrs.kind !== this.node.attrs.kind) return false;
    this.node = node;
    this.draw(decorations);
    return true;
  }
  stopEvent = (event: Event) => this.lead.contains(event.target as HTMLElement);
  ignoreMutation = (record: { target: globalThis.Node }) =>
    !this.contentDOM.contains(record.target);
}

/** Code, with its language, Copy and Run drawn under it. */
class CodeView implements NodeView {
  readonly dom: HTMLElement;
  readonly contentDOM: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly key = newKey();
  constructor(
    private node: Node,
    private readonly host: ViewHost,
  ) {
    this.contentDOM = element("code", "note-words");
    const pre = element("pre", "note-code", [this.contentDOM]);
    pre.spellcheck = false;
    pre.setAttribute("autocorrect", "off");
    pre.setAttribute("autocapitalize", "off");
    this.foot = element("div", "note-foot");
    this.foot.contentEditable = "false";
    this.dom = element("div", "note-line", [element("div", "note-box", [pre, this.foot])]);
    this.draw();
  }
  private draw() {
    this.dom.dataset.block = this.node.attrs.id;
    this.dom.dataset.kind = "code";
    this.dom.style.setProperty("--indent", String(this.node.attrs.indent));
    this.host.islands.add({ key: this.key, dom: this.foot, block: blockFrom(this.node) });
  }
  update(node: Node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.draw();
    return true;
  }
  stopEvent = (event: Event) => this.foot.contains(event.target as HTMLElement);
  ignoreMutation = (record: { target: globalThis.Node }) =>
    !this.contentDOM.contains(record.target);
  destroy = () => this.host.islands.drop(this.key);
}

/** A record, a table or a divider. All of it belongs to React. */
class ObjectView implements NodeView {
  readonly dom = element("div", "note-object");
  private readonly key = newKey();
  constructor(
    private node: Node,
    private readonly host: ViewHost,
  ) {
    this.dom.contentEditable = "false";
    this.draw();
  }
  private draw() {
    this.dom.dataset.block = this.node.attrs.id;
    this.host.islands.add({ key: this.key, dom: this.dom, block: blockFrom(this.node) });
  }
  update(node: Node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.draw();
    return true;
  }
  stopEvent = () => true;
  ignoreMutation = () => true;
  destroy = () => this.host.islands.drop(this.key);
}

/** A record named in a line, by what it is called now. */
class MentionView implements NodeView {
  readonly dom = document.createElement("a");
  constructor(
    node: Node,
    private readonly host: ViewHost,
  ) {
    const { href } = node.attrs;
    this.dom.href = href;
    this.dom.contentEditable = "false";
    this.draw = () => {
      this.dom.textContent = host.title(href) ?? href;
    };
    this.draw();
    host.mentions.add(this.draw);
  }
  private readonly draw: () => void;
  ignoreMutation = () => true;
  destroy = () => void this.host.mentions.delete(this.draw);
}

export const nodeViews = (host: ViewHost): Record<string, NodeViewConstructor> => ({
  line: (node, _view, _pos, decorations) => new LineView(node, decorations, host),
  codeBlock: (node) => new CodeView(node, host),
  object: (node) => new ObjectView(node, host),
  mention: (node) => new MentionView(node, host),
});
