/**
 * Where feedback shows when it is not a toast: on the button that was pressed, just above a form's
 * button, or on the page. `action-toast.ts` decides which; the rules are in docs/design/feedback.md.
 */
export type FeedbackId = string | number;
export type FeedbackAction = { label: string; onClick: () => void };
export type Problem = {
  id: FeedbackId;
  title: string;
  tone: "error" | "info";
  description?: string | undefined;
  action?: FeedbackAction | undefined;
};
/** One mounted button, form or page. Identity is all that matters. */
export type Place = { readonly kind: "button" | "form" | "page" };
type Press = { button: Place; form: Place | null };

/** A message this young when its form closes was the form's last word, so it goes to a toast. */
export const partingMs = 1_000;

const listeners = new Set<() => void>();
const notify = () => {
  for (const listener of listeners) listener();
};
export function subscribeFeedback(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

let pressed: Press | null = null;
let lastWork = 0;
const mounted = new Set<Place>();
const work = new Map<FeedbackId, { title: string; press: Press | null }>();
const formProblems = new Map<Place, Problem & { at: number }>();
/** Counts the fields on screen by their label, which is how a problem names its field. */
const fields = new Map<string, number>();
const fieldProblems = new Map<string, string>();
const pageProblems = new Map<FeedbackId, { page: Place; problem: Problem }>();
/** The pages in focus, newest last. */
const pages: Place[] = [];
/** Problems no page could show yet: a page's first read can fail while the page is still opening. */
const waiting = new Map<FeedbackId, Problem>();
const shownOn = new Map<Place, readonly Problem[]>();
const none: readonly Problem[] = [];
/** `drawn` when an alert on screen says it too, which a browser reads out by itself. */
type Announcement = { text: string; drawn: boolean };
let announcement: Announcement = { text: "", drawn: false };

/** Runs a press so that work and problems it reports straight away are known to be its own. */
export function pressing(press: Press | null, run: () => void) {
  const outer = pressed;
  pressed = press;
  // Asking again takes back what was wrong the last time.
  if (press?.form) clearFormProblems();
  try {
    run();
  } finally {
    pressed = outer;
  }
}
/** Carries the press through a confirmation, whose answer arrives after the press has ended. */
export function keepPress(run: () => void) {
  const press = pressed;
  return () => pressing(press, run);
}

export function mountPlace(place: Place, part: (problem: Problem) => void) {
  mounted.add(place);
  return () => {
    mounted.delete(place);
    const last = formProblems.get(place);
    formProblems.delete(place);
    if (last && Date.now() - last.at < partingMs) part(last);
  };
}

export function beginWork(title: string, id: FeedbackId = `work-${++lastWork}`) {
  work.set(id, { title, press: pressed });
  notify();
  return id;
}
/** Ends the work under `id` and says which press started it, or the press under way now. */
export function endWork(id: FeedbackId | undefined): Press | null {
  const ended = id === undefined ? undefined : work.get(id);
  if (id !== undefined) work.delete(id);
  if (ended) notify();
  return ended?.press ?? pressed;
}
export function workOn(button: Place) {
  let title: string | undefined;
  for (const item of work.values()) if (item.press?.button === button) title = item.title;
  return title;
}
/** The work under `id` now. Later work can take the same id, so a timer compares this. */
export const currentWork = (id: FeedbackId) => work.get(id);
/** Work whose button is gone or never was one, such as a menu item: nothing on screen shows it. */
export function workUnseen(id: FeedbackId) {
  const item = work.get(id);
  return item !== undefined && !(item.press && mounted.has(item.press.button));
}
/** Everything still running, for tests and for announcing work no button shows. */
export const runningWork = () => [...work.values()].map((item) => item.title);

/** Shows a problem above the form's button. False when that form is gone. */
export function showInForm(form: Place | null | undefined, problem: Problem) {
  if (!form || !mounted.has(form)) return false;
  formProblems.set(form, { ...problem, at: Date.now() });
  announce(problem.title, true);
  return true;
}
export const formProblem = (form: Place) => formProblems.get(form);
export function mountField(label: string) {
  fields.set(label, (fields.get(label) ?? 0) + 1);
  return () => {
    const left = (fields.get(label) ?? 1) - 1;
    if (left) return void fields.set(label, left);
    fields.delete(label);
    fieldProblems.delete(label);
  };
}
/** Says under the field what is wrong with it. False when no field on screen has that label. */
export function showInField(label: string, title: string) {
  if (!fields.has(label)) return false;
  fieldProblems.set(label, title);
  announce(title, true);
  return true;
}
export const fieldProblem = (label: string) => fieldProblems.get(label);
/** Typing or choosing again answers what the form said was wrong. */
export function clearFormProblems() {
  if (!formProblems.size && !fieldProblems.size) return;
  formProblems.clear();
  fieldProblems.clear();
  notify();
}
/** A field's own change handler, which also takes back what the form said was wrong. */
export const answering =
  <T>(change: ((value: T) => void) | undefined) =>
  (value: T) => {
    clearFormProblems();
    change?.(value);
  };

export function mountPage(page: Place) {
  pages.push(page);
  for (const problem of waiting.values()) showOnPage(problem);
  return () => void pages.splice(pages.indexOf(page), 1);
}
/** A page that is gone takes its problems with it; one beneath another page keeps them. */
export function forgetPage(page: Place) {
  for (const [id, entry] of pageProblems) if (entry.page === page) pageProblems.delete(id);
  shownOn.delete(page);
}
function redraw(page: Place) {
  shownOn.set(
    page,
    [...pageProblems.values()].filter((entry) => entry.page === page).map((entry) => entry.problem),
  );
  notify();
}
/** Shows a lasting problem on the page in focus. False when no page on screen can show one. */
export function showOnPage(problem: Problem) {
  const page = pageProblems.get(problem.id)?.page ?? pages.at(-1);
  if (!page) {
    waiting.set(problem.id, problem);
    return false;
  }
  waiting.delete(problem.id);
  // A read that keeps failing is said once.
  if (!pageProblems.has(problem.id)) announce(problem.title, true);
  pageProblems.set(problem.id, { page, problem });
  redraw(page);
  return true;
}
/** Takes back a problem no page has shown, for a toast. False when it was shown, is over or was said anew. */
export function takeWaiting(problem: Problem) {
  return waiting.get(problem.id) === problem && waiting.delete(problem.id);
}
export function clearPageProblem(id?: FeedbackId) {
  if (id === undefined) waiting.clear();
  else waiting.delete(id);
  for (const [key, { page }] of pageProblems) {
    if (id !== undefined && key !== id) continue;
    pageProblems.delete(key);
    redraw(page);
  }
}
export const problemsOn = (page: Place) => shownOn.get(page) ?? none;

/** Says a result to a screen reader when sight alone would show it. */
export function announce(text: string, drawn = false) {
  announcement = { text, drawn };
  notify();
}
export const lastAnnouncement = () => announcement;

/** Tests share one module, so each starts from nothing. */
export function resetFeedback() {
  pressed = null;
  work.clear();
  formProblems.clear();
  fieldProblems.clear();
  pageProblems.clear();
  waiting.clear();
  shownOn.clear();
  announcement = { text: "", drawn: false };
  notify();
}
