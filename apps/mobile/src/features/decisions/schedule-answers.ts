/** The two answers to a proposed time, the same wherever its card shows. */
export const scheduleAnswers = (workspace: string) => ({
  yesLabel: workspace === "calendar" ? "Move" : "Schedule",
  noLabel: "Keep",
});
