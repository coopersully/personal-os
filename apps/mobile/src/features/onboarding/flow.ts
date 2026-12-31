import type { AccountSetupStep, AccountSetupWorkspace } from "@personal-os/domain";
import { bandOrder } from "./band-layout";

/** The questions setup asks once there is an account. */
export type Question =
  "code" | "phone" | "workspaces" | "imports" | "alerts" | "place" | "briefing" | "agent" | "ready";

export type Offers = {
  /** The email still has to be shown to be theirs. */
  code: boolean;
  /** nohmi can text this person and doesn't yet. */
  phone: boolean;
  /** An account limited to some workspaces has nothing to choose, and no Today to set up. */
  everything: boolean;
  /** Something can be brought in for the workspaces that were kept. */
  imports: boolean;
  /** What iOS has not asked about yet. */
  alerts: boolean;
  place: boolean;
  /** The morning briefing is an iPhone notification. */
  briefing: boolean;
};

export function questions(offers: Offers): Question[] {
  const { code, phone, everything, imports, alerts, place, briefing } = offers;
  return [
    ...(code ? (["code"] as const) : []),
    ...(phone ? (["phone"] as const) : []),
    ...(everything ? (["workspaces"] as const) : []),
    ...(imports ? (["imports"] as const) : []),
    ...(alerts ? (["alerts"] as const) : []),
    ...(place ? (["place"] as const) : []),
    ...(everything && briefing ? (["briefing"] as const) : []),
    ...(everything ? (["agent"] as const) : []),
    "ready",
  ];
}

/** The order the questions come in, whether or not each is asked. */
const order: readonly Question[] = [
  "code",
  "phone",
  "workspaces",
  "imports",
  "alerts",
  "place",
  "briefing",
  "agent",
  "ready",
];
/** This question, or the next one that is asked. */
export const askedFrom = (question: Question, asked: readonly Question[]): Question =>
  order.slice(order.indexOf(question)).find((item) => asked.includes(item)) ?? "ready";

/** The step the account remembers once a question has been answered, or none when it hears nothing. */
export const savedAfter: Partial<Record<Question, AccountSetupStep>> = {
  phone: "workspaces",
  workspaces: "google",
  imports: "ready",
};

/** Where setup carries on. Earlier versions saved finer steps, and either can finish the other's. */
export function resumeAt(step: AccountSetupStep): Question {
  if (step === "welcome") return "code";
  if (step === "workspaces") return "workspaces";
  return step === "ready" ? "alerts" : "imports";
}

/** What a new account starts with: everything it may open. Later visits start from its own choice. */
export function firstKept(
  step: AccountSetupStep,
  saved: readonly AccountSetupWorkspace[],
  may: (workspace: AccountSetupWorkspace) => boolean,
): AccountSetupWorkspace[] {
  const chosen = step === "welcome" || !saved.length ? bandOrder : saved;
  return bandOrder.filter((workspace) => chosen.includes(workspace) && may(workspace));
}

/** The first word of a name, for a greeting. */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";
export const greeting = (name: string) =>
  firstName(name) ? `Morning, ${firstName(name)}.` : "Morning.";
