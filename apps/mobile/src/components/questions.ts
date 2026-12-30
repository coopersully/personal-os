/** One question with two answers, asked over whatever is open. */
export type Question = {
  title: string;
  message: string;
  accept: string;
  cancel: string;
  destructive: boolean;
  answer: (accepted: boolean) => void;
};

let ask: ((question: Question) => void) | null = null;

/** The app's own dialog takes the questions while it is mounted. Returns the cleanup. */
export function takeQuestions(show: (question: Question) => void) {
  ask = show;
  return () => {
    if (ask === show) ask = null;
  };
}

/**
 * Asks in a browser, or in the Mac app's web view. That web view has no confirmation of its own:
 * `window.confirm` shows nothing there and answers no, so a button that asks first looks dead. The
 * Mac app mounts `QuestionDialog` instead. Never call `window.confirm` anywhere else.
 */
export function askOnWeb(question: Question) {
  if (ask) ask(question);
  else question.answer(globalThis.confirm(`${question.title}\n\n${question.message}`));
}
