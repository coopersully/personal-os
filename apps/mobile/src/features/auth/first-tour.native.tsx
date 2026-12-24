import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Modal } from "react-native";
import { actionToast } from "../../components/action-toast";
import { useAuth } from "./context";
import { PictureTour } from "./picture-tour";
import { planTour, rememberTour } from "./tour-memory";

/** Lets the opening mark and the permissions page finish leaving before anything else arrives. */
export const tourDelayMs = 1200;

/**
 * The tour's one appearance by itself. `ready` is true on a main page once permissions are
 * settled. A new person gets the tour; someone who already used nohmi gets one notice with a
 * button. Any storage failure means neither, and nothing waits for this.
 */
export function FirstTour({ ready }: { ready: boolean }) {
  const userId = useAuth().state.user?.id;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ready || !userId) return;
    let live = true;
    const timer = setTimeout(() => {
      void (async () => {
        const plan = await planTour(userId);
        if (!live || plan === "none") return;
        await rememberTour(userId);
        if (!live) return;
        if (plan === "open") setOpen(true);
        else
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
  const close = () => setOpen(false);
  return (
    <Modal
      visible={open}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={close}
    >
      <PictureTour onFinish={close} />
    </Modal>
  );
}
