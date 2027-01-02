import type { ReactNode } from "react";
import { SectionTitle } from "../tasks/page-parts";

/** A stack under its section's title, for `frame`. The title leaves with the last question. */
export const titled = (cards: ReactNode) => (
  <>
    <SectionTitle title="Decisions" />
    {cards}
  </>
);
