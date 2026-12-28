import { normalizedPath } from "@personal-os/client-features/navigation";
import { type Href, router } from "expo-router";
import { workspaces } from "../theme";

/**
 * The page an address closes to when nothing is behind it: the Settings page it is under, the
 * workspace it belongs to, or home, which the shell turns into the account's own first page.
 * A record's screen is named for one item of its workspace, as `/task-goal` and `/finance-goal` are.
 */
export function parentPage(address: string): string {
  const path = normalizedPath(address);
  if (path.startsWith("/settings/")) return path.slice(0, path.lastIndexOf("/"));
  const root = path.slice(1).split(/[/-]/)[0];
  const workspace = workspaces.find(({ id }) => id === root || id === `${root}s`);
  return workspace ? `/${workspace.id}` : "/";
}

/**
 * Makes `router.back()` leave a page that is the first one of its tab (a reload or a link), where
 * Expo Router ignores Back, so Close, Cancel and Save did nothing there. It opens the page's parent,
 * as `leaveTo` does for a screen that names its own. The browser's Back button never comes here.
 *
 * Expo Router keeps one `router` object and assigns its methods again whenever the root mounts, so
 * this holds the newest `back` instead of replacing it once. The app never calls `useRouter()`,
 * which would make a separate object.
 */
export function leaveFirstPageOnBack() {
  let back = router.back;
  const leave: typeof back = (options) => {
    if (router.canGoBack()) back(options);
    else router.replace(parentPage(window.location.pathname) as Href);
  };
  Object.defineProperty(router, "back", {
    configurable: true,
    enumerable: true,
    get: () => leave,
    set: (next: typeof back) => {
      back = next;
    },
  });
}
