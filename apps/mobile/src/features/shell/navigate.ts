import { type Href, router } from "expo-router";
import { actionToast } from "../../components/action-toast";
import { dispatch } from "../../navigation/dispatch";

/**
 * The shell's one way to move: Expo Router is the only history owner, whether the next location
 * renders as an Expo route or in the web host. The location first goes through the central
 * dispatch, so a legacy link becomes canonical (replacing, not adding, an entry), an alias opens
 * its Expo screen, and an invalid link recovers with its Sonner notice.
 */
export function shellNavigate(href: string, { replace = false }: { replace?: boolean } = {}) {
  const result = dispatch(href);
  const target = result.href as Href;
  if (replace || result.replace) router.replace(target);
  else router.push(target);
  if (result.notice) actionToast("Open link").error(result.notice);
}
