import { useEffect, useState } from "react";

/** After this long, a wait owes the person a word. */
const long = 4_000;
/** True once what the caller stands in for has taken a while. */
export function useLongWait(waiting = true) {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    setPassed(false);
    if (!waiting) return;
    const timer = setTimeout(() => setPassed(true), long);
    return () => clearTimeout(timer);
  }, [waiting]);
  return waiting && passed;
}
