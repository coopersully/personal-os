/** The colors a person can give a record. White reads on each of them. */
export const lookColors = [
  { value: "#b8480b", label: "Orange" },
  { value: "#a06a00", label: "Amber" },
  { value: "#007f3d", label: "Green" },
  { value: "#0b7a86", label: "Teal" },
  { value: "#005be6", label: "Blue" },
  { value: "#7928ff", label: "Purple" },
  { value: "#d4005a", label: "Pink" },
  { value: "#55555c", label: "Gray" },
] as const;

const standard = lookColors.filter(({ label }) => label !== "Gray").map(({ value }) => value);

/** The color of a record nobody gave one: always the same for it, and not the same for them all. */
export function standardColor(id: string) {
  let sum = 0;
  for (const letter of id) sum = (sum * 31 + letter.charCodeAt(0)) >>> 0;
  return standard[sum % standard.length] as string;
}

/** The color a new record starts with: `first`, or the least used one once others have it. */
export function unusedColor(first: string, used: readonly string[]) {
  const times = (color: string) => used.filter((other) => other === color).length;
  return [first, ...standard].reduce((best, color) => (times(color) < times(best) ? color : best));
}
