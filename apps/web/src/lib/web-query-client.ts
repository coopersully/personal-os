import { currentApiOrigin } from "../api-origin.js";
import { queryWindowFocusPolicy } from "../features/desktop/query-policy.js";
import { isDesktopShell } from "../web-document.js";
import { createAppQueryClient } from "./query-client.js";

/** The query cache of a DOM page the Expo shell hosts. */
export function createWebQueryClient() {
  return createAppQueryClient(
    {
      queries: {
        refetchOnWindowFocus: queryWindowFocusPolicy(isDesktopShell(), window.location.hash),
        retry: false,
        staleTime: 15_000,
      },
    },
    { origin: currentApiOrigin },
  );
}
