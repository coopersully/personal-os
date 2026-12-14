import type { TextingAgentStatus } from "@personal-os/domain";
import { Link } from "react-router-dom";
import { LockIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
export function conversationSetupInstruction(readiness?: TextingAgentStatus["readiness"]) {
  return readiness === "permission_required"
    ? "Allow your connected agent to read, write and execute Texting."
    : "Choose a Claude routine and enable automatic replies in Texting settings.";
}

export function ConversationSetup({ status }: { status: TextingAgentStatus }) {
  return (
    <section
      aria-label="Messages setup"
      className="mx-auto flex w-full max-w-lg flex-col gap-6 py-6 sm:py-10"
    >
      <Empty className="p-0">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <LockIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>Connect your agent to unlock Messages</EmptyTitle>
          <EmptyDescription>
            {conversationSetupInstruction(status.readiness)}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
      <Button asChild>
        <Link to="/settings?page=texting">Open Texting settings</Link>
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Once your agent is connected, send your first message here. A phone number is optional.
      </p>
    </section>
  );
}
