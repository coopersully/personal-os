/** A POST whose body is the JSON of `value`. */
export const post = (value: unknown): RequestInit => ({
  method: "POST",
  body: JSON.stringify(value),
});

/** A query string from the values that are set. A list becomes one comma-separated value. */
export function toQuery(value: object): string {
  const parameters = new URLSearchParams();
  for (const [key, item] of Object.entries(value)) {
    if (item === undefined || item === null || item === "") continue;
    parameters.set(key, Array.isArray(item) ? item.join(",") : String(item));
  }
  return parameters.toString();
}
