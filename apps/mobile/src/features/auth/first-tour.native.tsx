import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Modal } from "react-native";
import { actionToast } from "../../components/action-toast";
import { useAuth } from "./context";
import { PictureTour } from "./picture-tour";
import { noteNewPerson, planTour, rememberTour } from "./tour-memory";

/** Lets the opening mark and the permissions page finish leaving before anything else arrives. */
export const tourDelayMs = 1200;

/**
 * The tour's one appearance by itself. `ready` is true on a main page with nothing open over it,
 * once permissions are settled. A new person gets the tour; someone who already used nohmi gets one notice with a
 * button. Any storage failure means neither, and nothing waits for this.
 */
export function FirstTour({ ready }: { ready: boolean }) {
  const userId = useAuth().state.user?.id;
  const [open, setOpen] = useState(false);
  // Whose tour has been on screen in this run, in case the phone could not save that.
  const shownTo = useRef<string | null>(null);
  useEffect(() => {
    if (userId) void noteNewPerson(userId).catch(() => {});
  }, [userId]);
  useEffect(() => {
    if (!ready || !userId) return;
    let live = true;
    const timer = setTimeout(() => {
      void (async () => {
        const plan = await planTour(userId);
        if (!live || plan === "none" || shownTo.current === userId) return;
        if (plan === "open") return setOpen(true);
        // Saved first, so a failed save can't make the notice come back at every launch.
        await rememberTour(userId);
        if (live)
          actionToast("Take the new tour").message({
            description: "Each workspace now has its own drawing.",
            duration: 10_000,
            action: { label: "Open", onClick: () => router.push("/settings/workspace-tour") },
          });
      })().catch(() => {});
    }, tourDelayMs);
    return () => {
      live = false;
      clearTimeout(timer);
      // A link or an alert that opens another page takes the tour's place.
      setOpen(false);
    };
  }, [ready, userId]);
  const remember = () => {
    if (!userId) return;
    shownTo.current = userId;
    void rememberTour(userId).catch(() => {});
  };
  const close = () => {
    remember();
    setOpen(false);
  };
  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="fullScreen"
      // Not before: iOS can refuse to open it, and it is then still due.
      onShow={remember}
      onRequestClose={close}
    >
      <PictureTour onFinish={close} />
    </Modal>
  );
}
