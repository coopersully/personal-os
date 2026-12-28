import { isPreparedManagedReply, type MailStewardshipQuestion } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useFinance } from "../finances/data";
import { useMail, useMailUpkeep } from "../mail/data";
import { useHeldSends } from "../mail/held-send";
import { useMailSenderScreening } from "../mail/rules";
import { useMailQueue } from "./mail-queue";

type Api = ReturnType<typeof useFinance>["api"];

/** While a reply waits out its ten seconds, no surface asks about it. */
export const heldReply = (threadId: string) => `managed-reply:${threadId}`;

/** Every open Mail question, oldest first. */
async function readMailQuestions(api: Api) {
  const items: MailStewardshipQuestion[] = [];
  let cursor: string | null | undefined;
  do {
    const page = await api.listMailQuestions({ limit: 100, ...(cursor ? { cursor } : {}) });
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}
/** The open Mail questions, shared by the stack that asks them and the page that counts them. */
export function useMailQuestions(enabled = true) {
  const { api, owner } = useFinance();
  return useQuery({
    queryKey: ["decisions", owner, "mail-questions"],
    queryFn: () => readMailQuestions(api),
    enabled: !!owner && enabled,
    refetchOnMount: "always",
    meta: { scopedReadFeedback: true },
  });
}
/** Whether Mail's agent is on. Without one, only new senders can ask anything. */
export function useMailAgent() {
  const hosts = useMailUpkeep();
  return {
    query: hosts,
    pending: hosts.isPending,
    active: hosts.data?.schedules.some((schedule) => schedule.state === "active") === true,
  };
}

/** How many things Mail asks right now, for the badge on the way to them. */
export function useMailDecisionCount() {
  const agent = useMailAgent();
  const mail = useMail();
  const queue = useMailQueue(mail, agent.active);
  const questions = useMailQuestions(agent.active);
  const screening = useMailSenderScreening(true);
  const held = useHeldSends();
  const written = (queue.managed.data?.decisions ?? []).filter(
    (reply) => isPreparedManagedReply(reply) && !held.has(heldReply(reply.threadId)),
  );
  return {
    agent,
    /** nohmi has answered, so a count of nothing means nothing. */
    settled: !!agent.query.data && (agent.active || !!screening.data),
    count:
      (queue.deferrals.data ? queue.rows.length + written.length : 0) +
      (questions.data?.length ?? 0) +
      (screening.data?.pending ?? 0),
  };
}
