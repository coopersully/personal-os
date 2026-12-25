import { usePathname } from "expo-router";
import { useRef } from "react";
import { ownerOf } from "./workspace-order";

/** Where the workspaces are, held while a page above them has the path. */
export function useHeldPath() {
  const path = usePathname();
  const held = useRef(path);
  if (ownerOf(path)) held.current = path;
  return held.current;
}
