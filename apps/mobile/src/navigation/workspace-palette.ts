import { colorRoles } from "@personal-os/design-tokens/native";

const navigation = (roles: (typeof colorRoles)["light"]) => ({
  index: roles.workspaceToday,
  tasks: roles.workspaceTasks,
  mail: roles.workspaceMail,
  calendar: roles.workspaceCalendar,
  finances: roles.workspaceFinances,
  notes: roles.workspaceNotes,
  neutral: roles.foregroundSecondary,
});

/** Shared native navigation colors, including generated menu artwork. */
export const workspacePalette = {
  light: navigation(colorRoles.light),
  dark: navigation(colorRoles.dark),
};

/** Each workspace's tile, from the sky its page opens with. White icons read on all of them. */
export const workspaceTile = {
  index: ["#8f8bd8", "#f2a56b"],
  mail: ["#8a0541", "#d4386f"],
  tasks: ["#4a1fa8", "#7f4be6"],
  calendar: ["#12408f", "#3f82dc"],
  finances: ["#0f5133", "#2f9a66"],
  notes: ["#5e3300", "#c98216"],
} as const;
