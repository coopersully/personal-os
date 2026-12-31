/** A view of the inbox its address can't name, such as Receipts, for the next time it opens. */
let next: string | undefined;
export const askInboxView = (view: string) => {
  next = view;
};
export const takeInboxView = () => {
  const view = next;
  next = undefined;
  return view;
};
