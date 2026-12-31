import type { Calendar, CreateEventInput, LocalDate } from "@personal-os/domain";
import { localDateToIso } from "@personal-os/domain";
import { router } from "expo-router";
import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Text, TextInput, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Chevron } from "../../components/chevron";
import { Dropdown, DropdownSurface } from "../../components/dropdown";
import { FormFeedback, usePressFeedback } from "../../components/feedback-places";
import { useTheme } from "../../theme";
import { calendarChoice, useCalendarOptions } from "./calendar-options";
import { carryTitle } from "./carried-title";
import { useEventDefaults, useEventWrites } from "./data";
import {
  createInput,
  draftProblem,
  draftSpan,
  type EventDraft,
  matchesDraft,
  newEventDraft,
  startingCalendar,
} from "./event-draft";
import { clockParam } from "./grid-logic";
import { type GridTheme, pill, reset } from "./grid-style.web";
import { formatDay } from "./logic";
import { spanLabel } from "./phone-parts";

/** The part of a day a new event was drawn on. Without a start, it takes the usual time. */
export type QuickSpan = { day: LocalDate; start?: number; end?: number };

const boxWidth = 320;
const edge = 8;

/**
 * The quick way to add an event, right where it was drawn: name it and press Enter. It covers the
 * title, the time and the calendar; "More options" carries all three to the full editor.
 */
export function QuickAdd({
  t,
  span,
  timeZone,
  calendars,
  scroller,
  style,
  onBusy,
  onClose,
}: {
  t: GridTheme;
  span: QuickSpan;
  timeZone: string;
  calendars: readonly Calendar[];
  /** The box stays inside the part of the grid on screen. */
  scroller: RefObject<HTMLElement | null>;
  /** Where the box would like to be. */
  style: CSSProperties;
  /** An event that may already have been sent holds the box where it is. */
  onBusy: (busy: boolean) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const defaults = useEventDefaults();
  const writes = useEventWrites();
  const writable = calendars.filter((calendar) => calendar.isWritable);
  const options = useCalendarOptions(writable);
  const [title, setTitle] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [unsure, setUnsure] = useState(false);
  const sent = useRef<CreateEventInput | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [nudge, setNudge] = useState({ x: 0, y: 0 });
  const calendar =
    writable.find(({ id }) => id === picked) ?? startingCalendar(writable, defaults.calendarId);
  const draft: EventDraft = {
    ...newEventDraft(
      localDateToIso(span.day),
      new Date(),
      timeZone,
      span.start !== undefined && span.end !== undefined
        ? span.end - span.start
        : defaults.durationMinutes,
      span.start === undefined ? undefined : clockParam(span.start),
    ),
    title,
    calendarId: calendar?.id ?? "",
  };
  const locked = writes.pending || unsure;
  const place = `${localDateToIso(span.day)}/${span.start}/${span.end}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: measured again where it is drawn next
  useLayoutEffect(() => {
    const pane = scroller.current?.getBoundingClientRect();
    const at = box.current?.getBoundingClientRect();
    if (!pane || !at) return;
    const into = (start: number, size: number, from: number, to: number) =>
      Math.max(from + edge - start, Math.min(0, to - edge - (start + size)));
    // `at` already holds the last nudge, so measure where the box would be without it.
    setNudge(({ x, y }) => ({
      x: into(at.left - x, at.width, pane.left, pane.right),
      y: into(at.top - y, at.height, pane.top, pane.bottom),
    }));
  }, [place, scroller]);
  const blank = !title.trim();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!blank || locked) return;
    // A press anywhere else puts an empty box away. One with a title stays until it is answered.
    const outside = ({ target }: globalThis.PointerEvent) => {
      if (!(target instanceof Element) || box.current?.contains(target)) return;
      if (target.closest('[role="dialog"], [role="menu"], [aria-modal="true"]')) return;
      close.current();
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [blank, locked]);
  const save = async () => {
    if (blank || writes.pending) return;
    const problem = draftProblem(draft, timeZone);
    if (problem || !calendar) {
      actionToast(problem ?? "Choose a calendar before saving.").error();
      return;
    }
    const again = !!sent.current;
    sent.current ??= createInput(draft, calendar, timeZone);
    onBusy(true);
    // A repeat reads the calendar first and sends nothing if the first attempt is there.
    const result = again
      ? await writes.createAfterCheck(sent.current, (found) => matchesDraft(found, draft, timeZone))
      : await writes.create(sent.current);
    if (result.ok || result.reason === "landed") {
      onBusy(false);
      return onClose();
    }
    if (result.reason === "unchecked" || result.reason === "uncertain") return setUnsure(true);
    // A refused create changed nothing, so the box opens up again for correction.
    sent.current = null;
    setUnsure(false);
    onBusy(false);
  };
  const more = () => {
    carryTitle(title);
    onClose();
    router.push({
      pathname: "/calendar-event-edit",
      params: {
        day: draft.startDate,
        time: draft.startTime,
        minutes: String(draft.automaticDurationMinutes),
      },
    });
  };
  const when = draftSpan(draft, "local", timeZone);
  const name = calendarChoice(options, draft.calendarId);
  const color = options.find(({ value }) => value === draft.calendarId)?.tile;
  return (
    <div
      ref={box}
      role="dialog"
      aria-label={`New event ${formatDay(span.day)}`}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || writes.pending) return;
        event.stopPropagation();
        onBusy(false);
        onClose();
      }}
      style={{
        position: "absolute",
        zIndex: 6,
        width: boxWidth,
        cursor: "auto",
        ...style,
        transform: `translate(${nudge.x}px, ${nudge.y}px)`,
      }}
    >
      <DropdownSurface style={{ padding: 14, gap: 10 }}>
        <FormFeedback>
          <TextInput
            accessibilityLabel="Event title"
            value={title}
            onChangeText={setTitle}
            onSubmitEditing={() => void save()}
            submitBehavior="submit"
            placeholder="Add title"
            placeholderTextColor={theme.secondary}
            maxLength={500}
            editable={!locked}
            autoFocus
            style={{ color: theme.ink, fontSize: 20, fontWeight: "700", minHeight: 32, padding: 0 }}
          />
          <Text style={{ color: theme.secondary, fontSize: 14, lineHeight: 20 }}>
            {[formatDay(span.day, "short"), when && spanLabel(when, timeZone)]
              .filter(Boolean)
              .join(" · ")}
          </Text>
          {writable.length > 1 && (
            <Dropdown
              label={`Calendar, ${name}`}
              menuLabel="Calendar"
              disabled={locked}
              style={{ alignSelf: "flex-start", maxWidth: "100%" }}
              groups={[
                {
                  id: "calendars",
                  items: options.map(({ value, ...option }) => ({
                    ...option,
                    id: value,
                    choice: "radio",
                    selected: value === draft.calendarId,
                    onPress: () => setPicked(value),
                  })),
                },
              ]}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  minHeight: 32,
                  paddingHorizontal: 10,
                  borderRadius: 10,
                  backgroundColor: theme.pressed,
                }}
              >
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 5,
                    backgroundColor: color as string,
                  }}
                />
                <Text
                  numberOfLines={1}
                  style={{ flexShrink: 1, color: theme.ink, fontSize: 14, fontWeight: "500" }}
                >
                  {name}
                </Text>
                <Chevron direction="down" color={theme.secondary} />
              </View>
            </Dropdown>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button
              type="button"
              disabled={locked}
              style={{ ...reset, padding: "0 10px", color: t.ink, fontSize: 15 }}
              onClick={more}
            >
              More options
            </button>
            <AddButton t={t} blank={blank} save={save} />
          </div>
        </FormFeedback>
      </DropdownSurface>
    </div>
  );
}

function AddButton({
  t,
  blank,
  save,
}: {
  t: GridTheme;
  blank: boolean;
  save: () => Promise<void>;
}) {
  const { label, busy, press } = usePressFeedback("Add");
  return (
    <button
      type="button"
      aria-label="Add event"
      aria-busy={busy || undefined}
      disabled={blank || busy}
      onClick={press(() => void save())}
      style={{
        ...pill(t),
        backgroundColor: t.tint,
        color: t.canvas,
        opacity: blank ? 0.4 : 1,
        cursor: blank ? "default" : "pointer",
      }}
    >
      {label}
    </button>
  );
}
