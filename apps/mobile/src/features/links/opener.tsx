import { ApiClientError } from "@personal-os/api-client";
import { type MailThreadSummary, mailThreadSummarySchema } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, useRootNavigationState } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useWorkspaceAccess } from "../../navigation/access";
import { useAuth } from "../auth/context";
import { LinkedConversation } from "../mail/linked-conversation";
import { finishConnection } from "./finish-connection";
import { pendingLink, subscribeToLinks, takeLink } from "./pending";
import { useQuickActions } from "./quick-actions";

const feedback = "open-link";

/**
 * Opens the queued nohmi link above whatever is on screen. It is mounted only for a signed-in
 * user, so a link that arrived earlier waits for sign-in. Outcomes are reported by Sonner alone.
 */
export function LinkOpener() {
  useQuickActions();
  const { session } = useAuth();
  const client = useQueryClient();
  const mail = useWorkspaceAccess().includes("mail");
  const ready = !!useRootNavigationState()?.key;
  const link = useSyncExternalStore(subscribeToLinks, pendingLink, pendingLink);
  const [conversation, setConversation] = useState<MailThreadSummary | null>(null);
  // Counts opens so a slower, superseded or abandoned read cannot show its conversation.
  const request = useRef(0);
  useEffect(
    () => () => {
      request.current += 1;
      dismissToast(feedback);
    },
    [],
  );
  useEffect(() => {
    if (!ready || !link) return;
    takeLink();
    request.current += 1;
    const mine = request.current;
    setConversation(null);
    if (link.kind === "screen") {
      dismissToast(feedback);
      router.push(link.href);
    } else if (link.kind === "connection") {
      void finishConnection(
        session.api(),
        link.answer,
        () => {
          for (const root of ["settings", "setup"])
            void client.invalidateQueries({ queryKey: [root] });
        },
        () => mine === request.current,
      );
    } else if (link.kind === "unsupported" || !mail) {
      actionToast("This link can’t be opened in nohmi.").error({ id: feedback });
    } else {
      actionToast("Opening conversation…").loading({ id: feedback });
      session
        .api()
        .getMailThread(link.id)
        .then((thread) => {
          const summary = mailThreadSummarySchema.parse(thread);
          if (mine !== request.current) return;
          dismissToast(feedback);
          setConversation(summary);
        })
        .catch((error: unknown) => {
          if (mine !== request.current) return;
          actionToast(
            error instanceof ApiClientError && error.status === 404
              ? "This conversation is no longer available."
              : "Couldn’t open this conversation. Check your connection and try again.",
          ).error({ id: feedback });
        });
    }
  }, [ready, link, session, mail, client]);
  return conversation ? (
    <LinkedConversation
      thread={conversation}
      close={() => {
        request.current += 1;
        setConversation(null);
      }}
    />
  ) : null;
}
