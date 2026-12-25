import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { AccessibilityInfo, Platform, Pressable, Text, View } from "react-native";
import { useShown } from "../navigation/shown";
import { radius, spacing, touchTarget, useTheme } from "../theme";
import { partingToast } from "./action-toast";
import {
  clearPageProblem,
  fieldProblem,
  forgetPage,
  formProblem,
  lastAnnouncement,
  mountField,
  mountPage,
  mountPlace,
  type Place,
  type Problem,
  pressing,
  problemsOn,
  subscribeFeedback,
  workOn,
} from "./feedback-store";
import { Icon } from "./icons";
import { usePageFocused } from "./page-focus";

const FormPlace = createContext<Place | null>(null);

function usePlace(kind: Place["kind"]) {
  const [place] = useState<Place>(() => ({ kind }));
  useEffect(() => mountPlace(place, partingToast), [place]);
  return place;
}

/** “Saving budget limit…” is too long for the button that is doing it; “Saving…” is enough. */
export function shortWork(title: string) {
  const [word = title] = title.split(/[\s…]/);
  return `${word}…`;
}

/**
 * Makes a button show its own work. Wrap the handler in `press`, and draw `label` instead of the
 * button's words: it reads “Saving…” until the work the press started has ended. The accessible name
 * stays the button's own, with `aria-busy`.
 */
export function usePressFeedback(label: string) {
  const button = usePlace("button");
  const form = useContext(FormPlace);
  const read = () => workOn(button);
  const title = useSyncExternalStore(subscribeFeedback, read, read);
  return {
    busy: title !== undefined,
    label: title === undefined ? label : shortWork(title),
    press: (run: () => void) => () => pressing({ button, form }, run),
  };
}

/** Holds a form's buttons and says, just above them, what stopped the last press. */
export function FormFeedback({
  children,
  solid = false,
}: PropsWithChildren<{
  /** The message floats over the form, so it needs its own ground. */
  solid?: boolean;
}>) {
  const form = usePlace("form");
  const read = () => formProblem(form);
  const problem = useSyncExternalStore(subscribeFeedback, read, read);
  return (
    <FormPlace value={form}>
      {problem && <FormProblem problem={problem} solid={solid} />}
      {children}
    </FormPlace>
  );
}

/** What is wrong with one field, in words under it. `actionToast(…).field(label)` fills it. */
export function FieldProblem({ label }: { label: string }) {
  const t = useTheme();
  const read = () => fieldProblem(label);
  const title = useSyncExternalStore(subscribeFeedback, read, read);
  useEffect(() => mountField(label), [label]);
  if (!title) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md }}
    >
      <Text style={{ color: t.destructive, fontSize: 15, lineHeight: 20 }}>{title}</Text>
    </View>
  );
}

function FormProblem({ problem, solid }: { problem: Problem; solid: boolean }) {
  const t = useTheme();
  const { action } = problem;
  return (
    <View
      accessibilityRole="alert"
      style={{
        width: "100%",
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        marginBottom: spacing.sm,
        ...(solid && {
          // The page's own color, lifted, so it never reads as one of the form's cards.
          backgroundColor: t.canvas,
          shadowColor: "#000000",
          shadowOpacity: t.dark ? 0.6 : 0.18,
          shadowRadius: 20,
          shadowOffset: { width: 0, height: 4 },
          borderRadius: radius.panel,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
        }),
      }}
    >
      {problem.tone === "error" && <Icon name="attention" size={20} color={t.destructive} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: t.ink, fontSize: 15, lineHeight: 20, fontWeight: "600" }}>
          {problem.title}
        </Text>
        {problem.description && (
          <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 20 }}>
            {problem.description}
          </Text>
        )}
      </View>
      {action && <ProblemAction label={action.label} onPress={action.onClick} />}
    </View>
  );
}

function ProblemAction({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  const feedback = usePressFeedback(label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: feedback.busy, busy: feedback.busy }}
      aria-busy={feedback.busy}
      disabled={feedback.busy}
      onPress={feedback.press(onPress)}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        minWidth: touchTarget,
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: spacing.lg,
        borderRadius: touchTarget / 2,
        backgroundColor: t.primary,
        opacity: feedback.busy ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Text
        maxFontSizeMultiplier={1.6}
        style={{ color: t.onPrimary, fontSize: 15, fontWeight: "600" }}
      >
        {feedback.label}
      </Text>
    </Pressable>
  );
}

/**
 * The problems that last until something is done about them, at the top of the page they affect.
 * `Screen` and `PictureScreen` draw this; a page with its own scroll view places it itself.
 */
export function PageProblems({
  onChange,
}: {
  /** Told whether the page is showing any. */
  onChange?: ((shown: boolean) => void) | undefined;
} = {}) {
  // Both, because during a switch the page being left keeps its focus a moment longer.
  const inFocus = usePageFocused();
  const focused = useShown() && inFocus;
  const [page] = useState<Place>(() => ({ kind: "page" }));
  const read = () => problemsOn(page);
  const problems = useSyncExternalStore(subscribeFeedback, read, read);
  // Before the effects of what is inside the page, which may already have a problem to report.
  useLayoutEffect(() => (focused ? mountPage(page) : undefined), [focused, page]);
  useEffect(() => () => forgetPage(page), [page]);
  // Several reads of one page can fail together; the page says so once and tries them all again.
  const titles = [...new Set(problems.map((problem) => problem.title))];
  const any = titles.length > 0;
  useEffect(() => {
    // A page being left keeps its last answer.
    if (focused) onChange?.(any);
  }, [any, focused, onChange]);
  if (!focused || !any) return null;
  return (
    <View style={{ gap: spacing.md, marginBottom: spacing.lg }}>
      {titles.map((title) => (
        <PageProblem key={title} problems={problems.filter((problem) => problem.title === title)} />
      ))}
    </View>
  );
}

/** The standard alert: what is wrong, an X at the top right and the fix at the bottom right. */
function PageProblem({ problems }: { problems: readonly Problem[] }) {
  const t = useTheme();
  const { title, description, action } = problems[0] as Problem;
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: t.surface,
        borderRadius: radius.panel,
        borderCurve: "continuous",
        paddingLeft: spacing.lg,
        paddingBottom: spacing.md,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
        <Text
          style={{
            flex: 1,
            paddingTop: spacing.md,
            color: t.ink,
            fontSize: 16,
            lineHeight: 21,
            fontWeight: "600",
          }}
        >
          {title}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={() => {
            for (const { id } of problems) clearPageProblem(id);
          }}
          style={({ pressed }) => ({
            width: touchTarget,
            height: touchTarget,
            alignItems: "center",
            justifyContent: "center",
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Icon name="cancel" size={18} color={t.secondary} />
        </Pressable>
      </View>
      {description && (
        <Text
          style={{ color: t.secondary, fontSize: 15, lineHeight: 20, paddingRight: spacing.lg }}
        >
          {description}
        </Text>
      )}
      {action && (
        <View style={{ alignItems: "flex-end", paddingRight: spacing.lg, paddingTop: spacing.md }}>
          <ProblemAction
            label={action.label}
            onPress={() => {
              for (const problem of problems) problem.action?.onClick();
            }}
          />
        </View>
      )}
    </View>
  );
}

/** Says to a screen reader the results that only sight would show. */
export function Announcements() {
  const said = useSyncExternalStore(subscribeFeedback, lastAnnouncement, lastAnnouncement);
  const web = Platform.OS === "web";
  useEffect(() => {
    if (!web && said.text) AccessibilityInfo.announceForAccessibility(said.text);
  }, [web, said]);
  if (!web) return null;
  return (
    <View
      aria-live="polite"
      style={{ position: "absolute", width: 1, height: 1, overflow: "hidden" }}
    >
      <Text>{said.drawn ? "" : said.text}</Text>
    </View>
  );
}
