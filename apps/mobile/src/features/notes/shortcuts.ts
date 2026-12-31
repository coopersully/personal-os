/** Every key Notes answers to, in the order the sheet lists them. */
export type Shortcut = { keys: string; does: string };
export const shortcutGroups: readonly { title: string; rows: readonly Shortcut[] }[] = [
  {
    title: "Anywhere in Notes",
    rows: [
      { keys: "⌘K", does: "Go to a page, or do something" },
      { keys: "⌘N", does: "New page" },
      { keys: "⌘D", does: "Today’s page" },
      { keys: "⌘/", does: "These shortcuts" },
    ],
  },
  {
    title: "On a page",
    rows: [
      { keys: "⌘F", does: "Find on the page" },
      { keys: "⇧⌘P", does: "Move to another page" },
      { keys: "⌘T", does: "Make a task from the line" },
      { keys: "[[", does: "Link a page" },
      { keys: "@", does: "Link a page, task, event or email" },
      { keys: "/", does: "Add something" },
    ],
  },
  {
    title: "While writing",
    rows: [
      { keys: "⌘B", does: "Bold" },
      { keys: "⌘I", does: "Italic" },
      { keys: "⌘E", does: "Code" },
      { keys: "⌘K", does: "Link the selected words" },
      { keys: "⌘↩", does: "Check a to-do, or start a line under this one" },
      { keys: "⌥↑ ⌥↓", does: "Move the line" },
      { keys: "⇥ ⇧⇥", does: "Move the line in or out" },
      { keys: "⌘Z ⇧⌘Z", does: "Undo and redo" },
    ],
  },
];

export type KeyCommand = "goTo" | "new" | "today" | "shortcuts" | "find" | "move" | "task";
type Pressed = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/** Which command a key press means. On a Mac Control belongs to the text field. */
export function keyCommand(press: Pressed, apple: boolean): KeyCommand | null {
  const held = apple ? press.metaKey && !press.ctrlKey : press.ctrlKey && !press.metaKey;
  if (!held || press.altKey) return null;
  const key = press.key.toLowerCase();
  if (press.shiftKey) return key === "p" ? "move" : key === "/" || key === "?" ? "shortcuts" : null;
  return (
    (
      {
        k: "goTo",
        n: "new",
        d: "today",
        "/": "shortcuts",
        f: "find",
        t: "task",
      } as Record<string, KeyCommand>
    )[key] ?? null
  );
}
/** Written for the keyboard in front of the person. */
export const drawnKeys = (keys: string, apple: boolean) =>
  apple
    ? keys
    : keys
        .replaceAll("⇧⌘", "Ctrl+Shift+")
        .replaceAll("⌘", "Ctrl+")
        .replaceAll("⌥", "Alt+")
        .replaceAll("⇧⇥", "Shift+Tab")
        .replaceAll("⇥", "Tab")
        .replaceAll("↩", "Enter");
export const isApple = () =>
  typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? "");
