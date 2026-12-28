/** Only the iPhone app receives pushes. */
export async function alertKey(): Promise<string | undefined> {
  return undefined;
}
export async function forgetAlerts(): Promise<void> {}
export async function showWorkspace(
  _fireTimes: Record<string, number>,
  _workspace: "tasks",
): Promise<void> {}
