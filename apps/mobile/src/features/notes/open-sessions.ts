import type { NoteSession } from "./session";

/** Open pages, and closed ones with words still on their way. Leaving a page loses nothing. */
export const sessions = new Map<string, { session: NoteSession; open: number }>();

/**
 * The person signed out, or someone else signed in. Nothing more is sent, so one person's words
 * never reach another's account. They stay on the device for when their writer is back.
 */
export function stopNoteSessions() {
  for (const { session } of sessions.values()) session.stop();
  sessions.clear();
}
