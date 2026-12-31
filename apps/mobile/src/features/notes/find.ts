/** Where the words are in `text`, whatever their case. */
export function findIn(text: string, words: string): { start: number; end: number }[] {
  const term = words.toLocaleLowerCase();
  if (!term.trim()) return [];
  const lower = text.toLocaleLowerCase();
  // A letter that grows in lower case would shift every place after it.
  const source = lower.length === text.length ? lower : text;
  const found = [];
  for (let at = source.indexOf(term); at >= 0; at = source.indexOf(term, at + term.length))
    found.push({ start: at, end: at + term.length });
  return found;
}

/** Blocks end a run of words, so "end" and "start" of two lines are not "endstart". */
const apart = "div, p, li, h1, h2, h3, h4, blockquote, pre, td, th, [role=heading]";

/** Every place under `root` that shows the words, across bold and link boundaries in one line. */
export function findRanges(root: HTMLElement, words: string): Range[] {
  const runs: { nodes: { node: Text; from: number }[]; text: string }[] = [];
  let line: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement;
    if (!parent || parent.closest("[data-find-skip], textarea, script, style")) continue;
    const holder = parent.closest(apart);
    if (holder !== line || !runs.length) runs.push({ nodes: [], text: "" });
    line = holder;
    const run = runs.at(-1) as (typeof runs)[number];
    run.nodes.push({ node, from: run.text.length });
    run.text += node.data;
  }
  const point = (run: (typeof runs)[number], at: number, end: boolean) => {
    const held = run.nodes.findLast(({ from }) => (end ? from < at : from <= at));
    return held ?? (run.nodes[0] as { node: Text; from: number });
  };
  return runs.flatMap((run) =>
    findIn(run.text, words).map(({ start, end }) => {
      const range = document.createRange();
      const first = point(run, start, false);
      const last = point(run, end, true);
      range.setStart(first.node, start - first.from);
      range.setEnd(last.node, end - last.from);
      return range;
    }),
  );
}
