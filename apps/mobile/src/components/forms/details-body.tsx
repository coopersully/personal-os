import type { PropsWithChildren } from "react";
import { spacing, useTheme } from "../../theme";
import { useHeaderRoom } from "../header-room";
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
  const room = useHeaderRoom();
  const refresh = usePageRefresh(refreshScope);
  return (
    <KeyboardScrollView
      {...room.scroll}
      style={{ flex: 1, backgroundColor: t.canvas, ...room.up, ...room.clear }}
      contentContainerStyle={{
        padding: spacing.page,
        paddingTop: room.top + spacing.page,
        paddingBottom: 112,
      }}
      refreshControl={
        refresh.enabled ? <PageRefreshIndicator refresh={refresh} offset={room.top} /> : undefined
      }
    >
      <PageRefreshMark refreshing={refresh.refreshing} top={room.top} />
      {children}
    </KeyboardScrollView>
  );
}
