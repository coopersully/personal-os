import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { actionToast } from "../../components/action-toast";

/**
 * The Mac window bridge (NOH-300), shared with the Vite renderer's contract from PR 562.
 *
 * AppKit owns the title bar buttons and the File, View and Go menu items. The renderer tells it
 * only which controls exist and whether each pane is open (`{ controls }` through the
 * `nohmiGlass` script handler); AppKit sends a chosen command back as a cancelable
 * `nohmi-command` event and treats cancellation as delivery. No route, title, record or draft
 * crosses the bridge.
 */
export type MacWindowControls = {
  ready: boolean;
  rail: boolean;
  railOpen: boolean;
  sidebar: boolean;
  sidebarOpen: boolean;
  chat: boolean;
  chatOpen: boolean;
  automations: boolean;
  find: boolean;
  compose: boolean;
};

type Handler = { postMessage(message: unknown): Promise<unknown> };

export function macGlassBridge(): Handler | undefined {
  if (typeof window === "undefined") return undefined;
  const handler = (window as Window & { webkit?: { messageHandlers?: { nohmiGlass?: Handler } } })
    .webkit?.messageHandlers?.nohmiGlass;
  return typeof handler?.postMessage === "function" ? handler : undefined;
}

/** Whether a dialog owns the keyboard; AppKit commands then wait, as they do in the Vite shell. */
function modalOpen() {
  return (
    typeof document !== "undefined" &&
    !!document.querySelector('[role="dialog"], [role="alertdialog"]')
  );
}

/**
 * Runs AppKit window commands. `run` returns whether the command had an owner; only then is the
 * event cancelled, so AppKit never reports a command that nothing performed.
 */
export function useMacWindowCommands(run: (command: string) => boolean) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (typeof window === "undefined") return;
    const receive = (event: Event) => {
      if (!macGlassBridge() || modalOpen() || !(event instanceof CustomEvent)) return;
      if (
        !event.defaultPrevented &&
        typeof event.detail === "string" &&
        latest.current(event.detail)
      )
        event.preventDefault();
    };
    window.addEventListener("nohmi-command", receive);
    return () => window.removeEventListener("nohmi-command", receive);
  }, []);
}

const resumeEvents = ["focus", "pageshow", "nohmi-window-visible", "nohmi-glass-ready"] as const;

/**
 * Publishes control availability to AppKit whenever it changes; unchanged flags are not resent.
 * As in the Vite renderer, the flags are sent again when AppKit installs its handler late
 * (`nohmi-glass-ready`), when the window returns, and after a command could not be delivered.
 * Returns whether AppKit accepted them, so the page can leave those controls to the title bar.
 */
export function useMacWindowControls(controls: MacWindowControls) {
  const last = useRef("");
  const key = JSON.stringify(controls);
  const latest = useRef(key);
  latest.current = key;
  const [accepted, setAccepted] = useState(false);
  const publish = useCallback(() => {
    const native = macGlassBridge();
    const next = latest.current;
    if (!native || last.current === next) return;
    last.current = next;
    void native
      .postMessage({ controls: JSON.parse(next) })
      .then((result) => {
        if (last.current === next) setAccepted(result === true);
      })
      .catch(() => {
        if (last.current === next) setAccepted(false);
      });
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a changed flag set republishes.
  useEffect(publish, [key, publish]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const resume = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      last.current = "";
      publish();
    };
    const failed = () => {
      setAccepted(false);
      // A dialog holds the keyboard and the page ignores commands on purpose; no error then.
      if (!modalOpen())
        actionToast("Window command").error("Couldn’t deliver the window command. Try again.");
      resume();
    };
    for (const event of resumeEvents) window.addEventListener(event, resume);
    window.addEventListener("nohmi-command-failed", failed);
    document.addEventListener("visibilitychange", resume);
    return () => {
      for (const event of resumeEvents) window.removeEventListener(event, resume);
      window.removeEventListener("nohmi-command-failed", failed);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [publish]);
  useEffect(() => {
    document.documentElement.classList.toggle("mac-titlebar", accepted);
  }, [accepted]);
  // A closed frame withdraws its controls and the title bar class, so a page rendered by the web
  // host shows its own controls rather than disabled title bar buttons.
  useEffect(
    () => () => {
      document.documentElement.classList.remove("mac-titlebar");
      const native = macGlassBridge();
      if (!native || !last.current) return;
      const withdrawn = { ...JSON.parse(last.current), ready: false };
      last.current = "";
      void native.postMessage({ controls: withdrawn }).catch(() => undefined);
    },
    [],
  );
  return accepted;
}

/** Go menu destinations, in AppKit's Command-1 to Command-5 order. */
export const macDestinations = {
  today: "/today",
  calendar: "/calendar",
  tasks: "/tasks",
  mail: "/mail/overview",
  finances: "/finances",
} as const;

/**
 * File > New Message belongs to the page that can write one. Mail registers its composer while
 * an account can send; the frame reports `compose` and runs it on the command.
 */
let composer: { run: () => void } | null = null;
const composerListeners = new Set<() => void>();
const notifyComposer = () => {
  for (const listener of composerListeners) listener();
};

export function useMacCompose(run: (() => void) | null) {
  const latest = useRef(run);
  latest.current = run;
  const available = run !== null;
  useEffect(() => {
    if (!available) return;
    const entry = { run: () => latest.current?.() };
    composer = entry;
    notifyComposer();
    return () => {
      if (composer !== entry) return;
      composer = null;
      notifyComposer();
    };
  }, [available]);
}

export function useMacComposeAvailable() {
  return useSyncExternalStore(
    (listener) => {
      composerListeners.add(listener);
      return () => {
        composerListeners.delete(listener);
      };
    },
    () => composer !== null,
    () => false,
  );
}

/** Opens the registered composer; false when no page can write a message. */
export function runMacCompose() {
  if (!composer) return false;
  composer.run();
  return true;
}
