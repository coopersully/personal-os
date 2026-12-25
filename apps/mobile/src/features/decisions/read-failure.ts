import { useEffect } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";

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
  useEffect(() => {
    // Each failed read stamps `errorUpdatedAt`, so a repeated failure renews the toast.
    if (isError && errorUpdatedAt)
      actionToast(title).problem({
        id,
        action: { label: "Retry", onClick: () => void refetch() },
      });
    else if (isSuccess) dismissToast(id);
  }, [isError, isSuccess, errorUpdatedAt, refetch, id, title]);
}
