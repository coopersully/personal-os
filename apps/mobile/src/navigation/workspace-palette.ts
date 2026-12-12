import { colorRoles } from "@personal-os/design-tokens/native";

const navigation = (roles: (typeof colorRoles)["light"]) => ({
  index: roles.workspaceToday,
  tasks: roles.workspaceTasks,
  mail: roles.workspaceMail,
  calendar: roles.workspaceCalendar,
  finances: roles.workspaceFinances,
  neutral: roles.foregroundSecondary,
});

/** Shared native navigation colors, including generated menu artwork. */
export const workspacePalette = {
  light: navigation(colorRoles.light),
  dark: navigation(colorRoles.dark),
};
