import { StrictMode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { MotionProvider } from "../../components/motion-provider.js";
import { Toaster } from "../../components/ui/sonner.js";
import { ProductLanding } from "./landing.js";

/** Takes over the prerendered landing markup without loading the signed-in application. */
export function mountLanding(container: HTMLElement) {
  const root = createRoot(container);
  flushSync(() =>
    root.render(
      <StrictMode>
        <MotionProvider>
          <ProductLanding />
          <Toaster />
        </MotionProvider>
      </StrictMode>,
    ),
  );
}
