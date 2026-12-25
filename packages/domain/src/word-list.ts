/**
 * "Mail", "Mail and Tasks" or "Mail, Tasks, and Calendar". The iPhone app's JavaScript engine has no
 * `Intl.ListFormat`, so shared and app code uses this instead.
 */
export function wordList(words: readonly string[]) {
  if (words.length < 3) return words.join(" and ");
  return `${words.slice(0, -1).join(", ")}, and ${words.at(-1)}`;
}
