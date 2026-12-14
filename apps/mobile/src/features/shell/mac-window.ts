import { useEffect, useRef } from "react";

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

/** Publishes control availability to AppKit whenever it changes; unchanged flags are not resent. */
export function useMacWindowControls(controls: MacWindowControls) {
  const last = useRef("");
  const key = JSON.stringify(controls);
  useEffect(() => {
    const native = macGlassBridge();
    if (!native || last.current === key) return;
    last.current = key;
    const root = document.documentElement;
    void native
      .postMessage({ controls: JSON.parse(key) })
      .then((accepted) => {
        if (last.current === key) root.classList.toggle("mac-titlebar", accepted === true);
      })
      .catch(() => {
        if (last.current === key) root.classList.remove("mac-titlebar");
      });
  }, [key]);
  // A closed frame withdraws its controls, so stale title bar buttons disable.
  useEffect(
    () => () => {
      const native = macGlassBridge();
      if (!native || !last.current) return;
      const withdrawn = { ...JSON.parse(last.current), ready: false };
      last.current = "";
      void native.postMessage({ controls: withdrawn }).catch(() => undefined);
    },
    [],
  );
}

/** Go menu destinations, in AppKit's Command-1 to Command-5 order. */
export const macDestinations = {
  today: "/today",
  calendar: "/calendar",
  tasks: "/tasks",
  mail: "/mail",
  finances: "/finances",
} as const;
