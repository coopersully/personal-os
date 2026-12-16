import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { installGlass } from "./features/desktop/glass.js";
import { isDesktopShell } from "./web-document.js";
import { WebRoot } from "./web-root.js";

export function mountApp(container: HTMLElement) {
  if (isDesktopShell()) installGlass();
  createRoot(container).render(
    <StrictMode>
      <WebRoot />
    </StrictMode>,
  );
}
