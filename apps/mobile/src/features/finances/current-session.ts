import { useRef } from "react";
import { useMounted } from "../../lib/use-mounted";
import { useFinance } from "./data";

/** Asks whether this screen is still open for the person who opened it. */
export function useCurrentSession() {
  const { owner } = useFinance();
  const mounted = useMounted();
  const latestOwner = useRef(owner);
  latestOwner.current = owner;
  return () => mounted.current && latestOwner.current === owner;
}
