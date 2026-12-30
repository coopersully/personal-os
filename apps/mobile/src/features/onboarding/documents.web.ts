import { actionToast } from "../../components/action-toast";
import { publicDocumentUrl } from "../../lib/public-documents";
import { isDesktopHost, openDesktopUrl } from "../shell/desktop-host";

/** Opens beside setup, so nothing typed is lost. */
export function openDocument(path: string) {
  const url = publicDocumentUrl(path);
  if (!isDesktopHost()) return void window.open(url, "_blank", "noopener");
  openDesktopUrl(url).catch(() =>
    actionToast("Couldn’t open the page").error("Try again in a moment."),
  );
}
