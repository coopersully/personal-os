import type { AccountSetupWorkspace, User, WeatherLocationOption } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Linking, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { plainReason } from "../../lib/plain-reason";
import { useAuth } from "../auth/context";
import { setRitualEnabled, useMorningBriefingChange } from "../briefing/setup-data";
import { readSkyLocation } from "../briefing/sky-location";
import { alertPermissionChanged } from "../notifications/events";
import { useFinancePush } from "../notifications/finance-push-provider";
import { useDueAlerts } from "../notifications/provider";
import { requestLocation, requestNotifications } from "../permissions/device";
import { rememberAsked } from "../permissions/prompt";
import { TodayCard } from "./art";
import { greeting } from "./flow";
import { ChoiceRow, Enter, Notice, Page, Rows, SceneButton, SceneField, SwitchRow } from "./parts";
import { Foot } from "./scene";
import { TimeDrag } from "./time-drag";

const samples = [
  { of: "mail", title: "Maya needs a reply", detail: "Are you free on Saturday?" },
  { of: "finances", title: "Rent goes out tomorrow", detail: "You’re covered." },
  { of: "tasks", title: "Return library books", detail: "Due today" },
] as const;

/**
 * What nohmi would say, and then iOS's own question. The page before it has one button, because
 * only iOS can take the answer. A no is final here, so what follows says where it can change.
 */
export function AlertsStep({
  kept,
  onBack,
  onNext,
}: {
  kept: readonly AccountSetupWorkspace[];
  onBack: () => void;
  onNext: () => void;
}) {
  const [answer, setAnswer] = useState<"yes" | "no" | null>(null);
  const push = useFinancePush();
  const due = useDueAlerts();
  const limited = kept.includes("mail") || kept.includes("finances");
  const ask = async () => {
    const id = actionToast("Asking…").loading();
    try {
      const granted = await requestNotifications();
      if (granted) alertPermissionChanged();
      actionToast(granted ? "Notifications are on" : "Notifications are off").success({ id });
      setAnswer(granted ? "yes" : "no");
    } catch {
      // Never hold setup behind a question iOS cannot show. Unanswered, it is asked next launch.
      actionToast("Couldn’t ask iOS").error({ id, description: "nohmi asks again later." });
      onNext();
    }
  };
  if (!answer) {
    const shown = samples.filter(({ of }) => kept.includes(of));
    return (
      <>
        <Page
          key="ask"
          title="Hear only what needs you"
          detail={`Your phone stays quiet otherwise.${limited ? " Mail and money send twelve a day at most." : ""}`}
          art={
            <View style={{ gap: 10, marginTop: 22 }}>
              {(shown.length ? shown : [briefingSample]).map(({ of, title, detail }, index) => (
                <Enter key={of} drop order={index + 1}>
                  <Notice icon={of} title={title} detail={detail} />
                </Enter>
              ))}
            </View>
          }
        />
        <Foot>
          <SceneButton label="Continue" onPress={() => void ask()} />
        </Foot>
      </>
    );
  }
  if (answer === "no")
    return (
      <>
        <Page
          key="no"
          title="Notifications are off"
          detail="That’s fine. Everything waits for you on Today. You can turn them on in iOS Settings."
        />
        <Foot onBack={onBack}>
          <SceneButton label="Open Settings" quiet onPress={() => void Linking.openSettings()} />
          <SceneButton label="Continue" onPress={onNext} />
        </Foot>
      </>
    );
  const rows = [
    kept.includes("mail") &&
      push && {
        of: "Mail",
        detail: "Someone is waiting for you",
        on: push.mailEnabled,
        busy: push.pending,
        change: (on: boolean) => push.change(on, "mail"),
      },
    kept.includes("finances") &&
      push && {
        of: "Finances",
        detail: "A bill, or a change in your money",
        on: push.enabled,
        busy: push.pending,
        change: (on: boolean) => push.change(on, "finance"),
      },
    kept.includes("tasks") &&
      due && {
        of: "Tasks",
        detail: "Something is due",
        on: due.enabled,
        busy: due.pending,
        change: due.setEnabled,
      },
  ].filter((row) => !!row);
  return (
    <>
      <Page
        key="yes"
        title="Notifications are on"
        detail="Each one tells you only what needs you. Turn off any you don’t want."
        sheetAt={262}
      >
        {rows.length > 0 && (
          <Rows>
            {rows.map(({ of, detail, on, busy, change }) => (
              <SwitchRow
                key={of}
                title={of}
                detail={detail}
                on={on}
                disabled={busy}
                onChange={change}
              />
            ))}
          </Rows>
        )}
      </Page>
      <Foot onBack={onBack}>
        <SceneButton label="Continue" onPress={onNext} />
      </Foot>
    </>
  );
}
const briefingSample = {
  of: "today",
  title: "Good morning",
  detail: "Two things need you today.",
} as const;

/** The weather where the phone is, or a city typed in when the phone may not say. */
export function PlaceStep({
  user,
  onBack,
  onNext,
}: {
  user: User;
  onBack: () => void;
  onNext: () => void;
}) {
  const { session } = useAuth();
  const [answer, setAnswer] = useState<"yes" | "no" | null>(null);
  const hello = greeting(user.displayName);
  const weather = useQuery({
    queryKey: ["setup", user.id, "weather"],
    queryFn: async () => {
      const { coordinates } = await readSkyLocation();
      return session.api().getWeather(coordinates);
    },
    enabled: answer === "yes",
    retry: false,
  });
  const ask = async () => {
    const id = actionToast("Asking…").loading();
    try {
      const granted = await requestLocation();
      await rememberAsked().catch(() => {});
      actionToast(granted ? "Location is on" : "Location is off").success({ id });
      setAnswer(granted ? "yes" : "no");
    } catch {
      actionToast("Couldn’t ask iOS").error({ id, description: "nohmi asks again later." });
      onNext();
    }
  };
  if (answer === "no") return <City user={user} onBack={onBack} onNext={onNext} />;
  const now = weather.data;
  return (
    <>
      <Page
        key={answer ?? "ask"}
        title={answer ? "Today knows your weather" : "Put your weather on Today"}
        detail={
          answer
            ? "You can turn this off in iOS Settings."
            : "Your location gives Today the right weather and sunset. nohmi reads it only while it’s open."
        }
        art={
          <TodayCard
            hello={hello}
            weather={
              now
                ? `${Math.round(now.temperatureF)}° in ${now.location.shortLabel}. ${now.condition}.`
                : null
            }
          />
        }
      />
      <Foot onBack={answer ? onBack : undefined}>
        <SceneButton label="Continue" onPress={answer ? onNext : () => void ask()} />
      </Foot>
    </>
  );
}

function City({ user, onBack, onNext }: { user: User; onBack: () => void; onNext: () => void }) {
  const { session } = useAuth();
  const [typed, setTyped] = useState(user.homeLocation?.label ?? "");
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<WeatherLocationOption | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(chosen ? "" : typed.trim()), 300);
    return () => clearTimeout(timer);
  }, [typed, chosen]);
  const places = useQuery({
    queryKey: ["setup", user.id, "places", query],
    queryFn: () => session.api().searchWeatherLocations(query),
    enabled: query.length >= 2 && query !== user.homeLocation?.label,
  });
  const save = async () => {
    if (!chosen) return onNext();
    const id = actionToast("Saving…").loading();
    const epoch = session.epoch();
    try {
      const saved = await session.api().updateUser({ homeLocation: chosen });
      session.acceptUserUpdate(saved, epoch);
      actionToast("City saved").success({ id });
      onNext();
    } catch (error) {
      actionToast("Couldn’t save your city").error({ id, description: plainReason(error) });
    }
  };
  const found = chosen ? [chosen] : (places.data ?? []).slice(0, 4);
  const none = !chosen && places.isSuccess && !found.length;
  return (
    <>
      <Page
        key="no"
        title="Type a city instead"
        detail="Today still gets its weather and sunset. Leave it empty to go without."
        sheetAt={262}
      >
        <SceneField
          label="City"
          placeholder="Portland"
          value={typed}
          error={
            places.isError
              ? "Couldn’t look that up. Check your connection."
              : none
                ? "No city by that name. Try another spelling."
                : undefined
          }
          onChangeText={(value) => {
            setTyped(value);
            setChosen(null);
          }}
          autoCorrect={false}
          textContentType="addressCity"
        />
        {found.length > 0 && (
          <Rows>
            {found.map((place) => (
              <ChoiceRow
                key={`${place.label}:${place.coordinates.latitude}:${place.coordinates.longitude}`}
                title={place.label}
                chosen={place === chosen}
                onPress={() => {
                  setChosen(place);
                  setTyped(place.label);
                }}
              />
            ))}
          </Rows>
        )}
      </Page>
      <Foot onBack={onBack}>
        <SceneButton label="Continue" onPress={() => void save()} />
      </Foot>
    </>
  );
}

/** When the day starts, and whether nohmi walks through its beginning and end. */
export function BriefingStep({
  user,
  minute,
  onMinute,
  onBack,
  onNext,
}: {
  user: User;
  minute: number;
  onMinute: (minute: number) => void;
  onBack: (() => void) | undefined;
  onNext: () => void;
}) {
  const { session } = useAuth();
  const change = useMorningBriefingChange();
  const [checkIns, setCheckIns] = useState({ morning: false, night: false });
  const clock = `${Math.floor(minute / 60)}:${String(minute % 60).padStart(2, "0")}`;
  const saved = useRef(false);
  const next = () => {
    if (!saved.current) {
      saved.current = true;
      // Setup goes on. Each save says so itself when it fails, and Settings has all three.
      change.mutate({ enabled: true, minute });
      void (async () => {
        for (const kind of ["morning", "night"] as const)
          if (checkIns[kind])
            await setRitualEnabled(session.api(), kind, true, user.planningTimezone);
      })().catch((error: unknown) =>
        actionToast("Couldn’t turn on your check-ins").error(plainReason(error)),
      );
    }
    onNext();
  };
  return (
    <>
      <Page
        title="When does your day start?"
        detail="Your briefing arrives then: one notification with what the day needs."
        art={
          <Enter order={2} style={{ marginTop: 6 }}>
            <TimeDrag minute={minute} onChange={onMinute} />
          </Enter>
        }
        sheetAt={440}
      >
        <Notice
          icon="today"
          title={greeting(user.displayName)}
          detail="Two things need you today."
          when={clock}
        />
        <Rows>
          <SwitchRow
            title="Morning check-in"
            detail="One minute. A list you tick off"
            on={checkIns.morning}
            onChange={(morning) => setCheckIns((now) => ({ ...now, morning }))}
          />
          <SwitchRow
            title="Evening check-in"
            detail="One minute, to close the day"
            on={checkIns.night}
            onChange={(night) => setCheckIns((now) => ({ ...now, night }))}
          />
        </Rows>
      </Page>
      <Foot onBack={onBack}>
        <SceneButton label="Continue" onPress={next} />
      </Foot>
    </>
  );
}
