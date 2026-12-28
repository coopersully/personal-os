import { useEffect } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useShown } from "../../navigation/shown";

/**
 * One retryable Sonner error for each failed read of a scoped query (the shared read toast stays
 * silent), renewed by every later failure and dismissed once a read succeeds.
 */
export function useReadFailure(
  query: {
    isError: boolean;
    isSuccess: boolean;
    errorUpdatedAt: number;
    refetch: () => Promise<unknown>;
  },
  id: string,
  title: string,
) {
  const { isError, isSuccess, errorUpdatedAt, refetch } = query;
  // Only the page on screen says what failed. Opened again, it says so then.
  const shown = useShown();
  useEffect(() => {
    if (!shown) return;
    // Each failed read stamps `errorUpdatedAt`, so a repeated failure renews the toast.
    if (isError && errorUpdatedAt)
      actionToast(title).problem({
        id,
        action: { label: "Retry", onClick: () => void refetch() },
      });
    else if (isSuccess) dismissToast(id);
  }, [isError, isSuccess, errorUpdatedAt, refetch, id, title, shown]);
}
