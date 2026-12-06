/**
 * Leaves the Expo shell for a location the web host renders, as a new document. A redirect
 * replaces the current entry; a followed link (`push`) adds one, so Back returns to the shell.
 * The step 4 fallback loader replaces this with an in-document handoff.
 */
export function handOff(href: string, { push = false }: { push?: boolean } = {}) {
  if (push) window.location.assign(href);
  else window.location.replace(href);
}
