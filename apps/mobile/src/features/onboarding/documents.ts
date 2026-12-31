import { Linking } from "react-native";
import { actionToast } from "../../components/action-toast";
import { publicDocumentUrl } from "../../lib/public-documents";

/** Opens one of the public site's documents in the browser. */
export function openDocument(path: string) {
  void Linking.openURL(publicDocumentUrl(path)).catch(() =>
    actionToast("Couldn’t open the page").error("Try again in a moment."),
  );
}
