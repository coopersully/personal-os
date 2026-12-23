import type { PropsWithChildren } from "react";
import { spacing, useTheme } from "../../theme";
import { KeyboardScrollView } from "../keyboard-scroll-view";
import { PageRefreshIndicator, PageRefreshMark, usePageRefresh } from "../page-refresh";

/** `FormBody` for a page that shows saved records rather than a draft: a pull rereads them. */
export function DetailsBody({
  children,
  refreshScope,
}: PropsWithChildren<{
  /** Query key roots a pull rereads. */
  refreshScope: readonly string[];
}>) {
  const t = useTheme();
  const refresh = usePageRefresh(refreshScope);
  return (
    <KeyboardScrollView
      contentInsetAdjustmentBehavior="automatic"
      style={{ flex: 1, backgroundColor: t.canvas }}
      contentContainerStyle={{ padding: spacing.page, paddingBottom: 112 }}
      refreshControl={refresh.enabled ? <PageRefreshIndicator refresh={refresh} /> : undefined}
    >
      <PageRefreshMark refreshing={refresh.refreshing} />
      {children}
    </KeyboardScrollView>
  );
}
