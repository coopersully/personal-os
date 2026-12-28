import { mobileAppOrigin } from "../features/auth/context";
import { currentWebLink } from "../features/auth/origin";
import { redirectLink } from "../features/links/intent";

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  return redirectLink(currentWebLink(path), initial, mobileAppOrigin);
}
