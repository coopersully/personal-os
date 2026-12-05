import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { GuidedSetupPage } from "../../components/guided-setup-page";
import { SetupAvatarMotion } from "../../components/setup-avatar";
import { tourTitles, WorkspaceTour } from "./workspace-tour";

export function WorkspaceTourScreen({
  onFinish,
  finishLabel = "Done",
}: {
  onFinish: () => void;
  finishLabel?: string;
}) {
  const [page, setPage] = useState(0);
  const announcedPage = useRef(page);
  const last = page === tourTitles.length - 1;
  useEffect(() => {
    if (announcedPage.current === page) return;
    announcedPage.current = page;
    AccessibilityInfo.announceForAccessibility(
      `${tourTitles[page]}, example ${page + 1} of ${tourTitles.length}`,
    );
  }, [page]);
  return (
    <SetupAvatarMotion>
      <GuidedSetupPage
        step={page}
        title={tourTitles[page] ?? ""}
        back={page > 0 ? () => setPage(page - 1) : undefined}
        backLabel="Previous preview"
        secondary={onFinish}
        secondaryLabel="Skip tour"
        next={last ? onFinish : () => setPage(page + 1)}
        nextLabel={last ? finishLabel : "Next"}
      >
        <WorkspaceTour page={page} />
      </GuidedSetupPage>
    </SetupAvatarMotion>
  );
}
