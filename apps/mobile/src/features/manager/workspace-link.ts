const destinations = {
  today: { title: "Today", path: "/today" },
  calendar: { title: "Calendar", path: "/calendar" },
  tasks: { title: "Tasks", path: "/tasks" },
  mail: { title: "Mail", path: "/mail" },
  finances: { title: "Finance", path: "/finances" },
} as const;
export function managerWorkspaceLink(text: string) {
  const match = /\[\[workspace:(today|calendar|tasks|mail|finances)\]\]\s*$/.exec(text);
  if (!match) return { body: text, destination: null };
  return {
    body: text.slice(0, match.index).trimEnd(),
    destination: destinations[match[1] as keyof typeof destinations],
  };
}
