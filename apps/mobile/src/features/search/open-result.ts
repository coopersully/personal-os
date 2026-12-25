import type { SearchableWorkspace, WorkspaceSearchResult } from "@personal-os/domain";
import { router } from "expo-router";
import { offerLink } from "../links/pending";
import { searchDestination } from "./destinations";

/** Opens a result as a link to it would. */
export function openSearchResult(workspace: SearchableWorkspace, item: WorkspaceSearchResult) {
  const destination = searchDestination(workspace, item);
  if (destination.kind === "conversation") offerLink(destination);
  else if (destination.open === "push") router.push(destination.href);
  else router.navigate(destination.href);
}
