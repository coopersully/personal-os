import { requireOptionalNativeModule } from "expo";
import { useEffect } from "react";
import { offerLink } from "./pending";
import { quickActions } from "./quick-actions";

type QuickActionsModule = {
  take(): Promise<string | null>;
  addListener(event: "onPick", listener: () => void): { remove(): void };
};

/** Opens the shortcut picked on the Home Screen icon, once, like a link to that screen. */
export function useQuickActions() {
  useEffect(() => {
    // A build from before the shortcuts has no module and no shortcuts either.
    const native = requireOptionalNativeModule<QuickActionsModule>("QuickActions");
    if (!native) return;
    const open = () =>
      void native.take().then(
        (type) => {
          const href = type ? quickActions[type] : undefined;
          if (href) offerLink({ kind: "screen", href });
        },
        () => undefined,
      );
    const listener = native.addListener("onPick", open);
    open();
    return () => listener.remove();
  }, []);
}
