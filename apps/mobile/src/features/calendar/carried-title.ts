let carried = "";

/** Keeps a title out of the address when the quick box hands its event to the full editor. */
export const carryTitle = (title: string) => {
  carried = title;
};

/** The title that was typed in the quick box, once. */
export const takeTitle = () => {
  const title = carried;
  carried = "";
  return title;
};
