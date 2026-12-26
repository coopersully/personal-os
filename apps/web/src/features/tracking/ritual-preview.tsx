import { type RitualState, ritualDefinitionForDate, ritualIsAnswered } from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import { isDesktop } from "../desktop/bridge.js";
import { showRitualPreview } from "../desktop/ritual-bridge.js";
import { RitualChecklist } from "./ritual-overlay.js";
export function RitualPreviewChecklist({
  initialState,
  onClose,
}: {
  initialState: RitualState;
  onClose: () => void;
}) {
  const [state, setState] = useState(initialState);
  const ref = useRef(state);
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [onClose]);
  function store(next: RitualState) {
    ref.current = next;
    setState(next);
    return next;
  }
  return (
    <RitualChecklist
      state={state}
      onPreviewDateChange={(date) => {
        const current = ref.current.current;
        if (!current || date === current.scheduledLocalDate) return;
        const definition = ref.current.definitions.find((item) => item.id === current.ritualId);
        if (!definition) return;
        store({
          ...ref.current,
          current: {
            ...current,
            scheduledLocalDate: date,
            definition: ritualDefinitionForDate(definition, date),
            responses: [],
            revision: current.revision + 1,
          },
        });
      }}
      preview
      saveResponse={async (stepId, input) => {
        const current = ref.current.current!;
        return store({
          ...ref.current,
          current: {
            ...current,
            revision: current.revision + 1,
            responses: [
              ...current.responses,
              {
                id: input.requestId,
                requestId: input.requestId,
                stepId,
                value: input.value,
                submitted: input.submitted,
                observedAt: input.observedAt,
                recordedAt: new Date().toISOString(),
              },
            ],
          },
        });
      }}
      act={async (input) => {
        if (input.kind === "complete" && !ritualIsAnswered(ref.current.current!))
          return { outcome: "conflict", state: ref.current };
        if (input.kind === "complete") {
          if (isDesktop()) await showRitualPreview(null, true);
          else {
            document.documentElement.classList.add("ritual-exiting");
            await new Promise((resolve) =>
              setTimeout(
                resolve,
                window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 650,
              ),
            );
            onClose();
            document.documentElement.classList.remove("ritual-exiting");
          }
        } else onClose();
        return { outcome: "applied", state: ref.current };
      }}
    />
  );
}
