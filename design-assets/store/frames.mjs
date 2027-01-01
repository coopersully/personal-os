/**
 * The App Store frames, in the order they show. Each names one raw capture in raw/ and says one
 * true thing about it. Apple's rules for these words are in docs/design/store-listing.md.
 */
export const frames = [
  {
    id: "01-today",
    shot: "01-today-light",
    title: "Your day,\nin one sentence.",
    line: "Then what needs you, and what is next.",
  },
  {
    id: "02-decisions",
    shot: "03-decision-light",
    title: "It asks for\na yes or a no.",
    line: "One at a time. Most answers can be undone.",
  },
  {
    id: "03-mail",
    shot: "04-mail-overview-light",
    title: "Mail that\nneeds a reply.",
    line: "Receipts and newsletters are filed, with Undo.",
  },
  {
    id: "04-calendar",
    shot: "07-calendar-day-light",
    title: "Every calendar,\none day.",
    line: "The same event on two calendars shows once.",
  },
  {
    id: "05-tasks",
    shot: "10-tasks-today-light",
    title: "What is left\ntoday, in order.",
    line: "Tasks, projects, habits and goals.",
  },
  {
    id: "06-finances",
    shot: "13-finances-light",
    title: "Am I okay\nuntil payday?",
    line: "It reads your accounts and can’t move money.",
  },
  {
    id: "07-notes",
    shot: "17-note-light",
    title: "Notes that hold\nreal tasks.",
    line: "A task or an event on a page is the real one.",
  },
  {
    id: "08-agents",
    shot: "18-access-light",
    title: "Off, Read\nor Change.",
    line: "Choose what your AI app can do.",
  },
  {
    id: "09-widgets",
    shot: "23-widgets-light",
    title: "Often, a glance\nis enough.",
    line: "Widgets for your day, mail, tasks and money.",
  },
  {
    id: "10-dark",
    shot: "01-today-dark",
    title: "Light or dark.",
    line: "It follows your iPhone.",
    dark: true,
  },
];
