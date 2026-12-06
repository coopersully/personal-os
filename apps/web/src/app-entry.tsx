import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { WebRoot } from "./web-root.js";

export function mountApp(container: HTMLElement) {
  createRoot(container).render(
    <StrictMode>
      <WebRoot />
    </StrictMode>,
  );
}
