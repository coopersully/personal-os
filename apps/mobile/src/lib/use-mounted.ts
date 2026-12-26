import { useEffect, useRef } from "react";

/** Whether this screen is still open. Read `current` after a slow request, before changing it. */
export function useMounted() {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}
