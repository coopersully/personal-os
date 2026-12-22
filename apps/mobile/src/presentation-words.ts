/** Turns an API word such as `reconnect_required` into a label: "Reconnect required". */
export const wordLabel = (value: string) =>
  value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
