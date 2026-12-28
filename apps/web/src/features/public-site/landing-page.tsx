import { MotionProvider } from "../../components/motion-provider.js";
import { ProductLanding } from "./landing.js";

/** What the generator renders and the browser hydrates, so both draw the same tree. */
export function LandingPage({ playIntro = false }: { playIntro?: boolean }) {
  return (
    <MotionProvider>
      <ProductLanding playIntro={playIntro} />
    </MotionProvider>
  );
}
