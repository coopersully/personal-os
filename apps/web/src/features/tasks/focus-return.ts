/*
 * Keyboard focus return for task editors opened from a row (NOH-146). The editor is a dialog
 * with no Radix trigger, so without this its close would drop focus on the document body.
 * Rows carry `data-task-key`; their open control is the row's primary action.
 */
const primaryAction = '[data-slot="task-item-primary-action"]';
const rowSelector = (key: string) => `[data-task-key="${CSS.escape(key)}"]`;

let pending: { key: string; list: Element | null; index: number } | null = null;

/** Records the row a task editor is about to open from. */
export function rememberTaskFocusReturn(key: string) {
  const row = document.querySelector(rowSelector(key));
  const list = row?.closest('[role="list"]') ?? null;
  const rows = list ? Array.from(list.querySelectorAll("[data-task-key]")) : [];
  pending = { key, list, index: row ? rows.indexOf(row) : -1 };
}

/**
 * Focuses the remembered row's open control, or the row now in its place when the record
 * left the list (for example after completing it). Returns false when there is nothing to
 * restore, so the dialog keeps its default close behavior.
 */
export function restoreTaskFocusReturn(): boolean {
  const target = pending;
  pending = null;
  if (!target) return false;
  let next = document
    .querySelector(rowSelector(target.key))
    ?.querySelector<HTMLElement>(primaryAction);
  if (!next && target.list?.isConnected && target.index >= 0) {
    const rows = Array.from(target.list.querySelectorAll("[data-task-key]"));
    next = rows[Math.min(target.index, rows.length - 1)]?.querySelector<HTMLElement>(primaryAction);
  }
  if (!next) return false;
  next.focus();
  return true;
}
