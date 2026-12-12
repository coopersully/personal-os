// Keep the complete navigation destination even when the visible URL is too long for a phone.
export function webLink(value: string) {
  if (!/^https?:\/\//i.test(value)) return undefined;
  try {
    const url = new URL(value);
    if (url.username || url.password) return undefined;
    return { text: value.length > 64 ? url.host : value, href: url.href };
  } catch {
    return undefined;
  }
}

export function mailTextRuns(text: string) {
  const runs: { text: string; href?: string }[] = [];
  let start = 0;
  for (const match of text.matchAll(/\bhttps?:\/\/[^\s<>"'\x60[\]]+/gi)) {
    let value = match[0].replace(/[.,;:!?]+$/, "");
    const open = value.split("(").length;
    let excess = value.split(")").length - open;
    while (excess-- > 0 && value.endsWith(")")) value = value.slice(0, -1);
    const link = webLink(value);
    if (!link) continue;
    const prefix = text.slice(start, match.index);
    const end = match.index + value.length;
    // Plain MIME alternatives often spell out a button as "View activity ( URL )".
    // Reuse explicit Markdown labels and recognizable action labels; preserve other prose.
    const label =
      /\[([^[\]\n]{1,100})\]\( *$/u.exec(prefix) ??
      /\b((?:view|manage|track|update|download|open|review|visit) (?:your |my |the )?(?:activity|account|order|receipt|statement|preferences|subscription|details|invoice|website)|privacy policy|unsubscribe|contact us|chat with us|licenses) *\( *$/iu.exec(
        prefix,
      );
    const closing = label && /^ *\)/u.exec(text.slice(end, end + 16));
    if (label && closing && label[1]) {
      if (label.index) runs.push({ text: prefix.slice(0, label.index) });
      runs.push({ ...link, text: label[1] });
      start = end + closing[0].length;
    } else {
      if (prefix) runs.push({ text: prefix });
      runs.push(link);
      start = end;
    }
  }
  if (start < text.length) runs.push({ text: text.slice(start) });
  return runs;
}
