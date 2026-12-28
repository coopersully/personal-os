// The landing's own small browser bundle. The page is static HTML from the public site
// generator; this file brings it to life without loading any of the signed-in app.
import { createRoot, hydrateRoot } from "react-dom/client";
import { Toaster } from "../../components/ui/sonner.js";
import { LandingPage } from "./landing-page.js";

const introKey = "nohmi:landing-intro";

/** The opening plays once a visit, and never over a link into the page. */
function introDue(): boolean {
  if (location.hash) return false;
  try {
    if (sessionStorage.getItem(introKey)) return false;
    sessionStorage.setItem(introKey, "1");
    return true;
  } catch {
    return false;
  }
}

const root = document.getElementById("root");
if (root) hydrateRoot(root, <LandingPage playIntro={introDue()} />);

const toasts = document.createElement("div");
document.body.append(toasts);
createRoot(toasts).render(<Toaster theme="light" />);
