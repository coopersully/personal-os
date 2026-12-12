import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ProductLanding } from "./landing.js";

/** Takes over the prerendered landing markup without loading the signed-in application. */
export function mountLanding(container: HTMLElement) {
  createRoot(container).render(
    <StrictMode>
      <ProductLanding />
    </StrictMode>,
  );
}
