import { type Href, router } from "expo-router";

/**
 * Closes a screen: back when there is history, else to `parent`. A browser can open an editor as
 * the first page of the tab (a reload or a pasted link), where Back would do nothing.
 */
export function leaveTo(parent: Href) {
  if (router.canGoBack()) router.back();
  else router.replace(parent);
}
