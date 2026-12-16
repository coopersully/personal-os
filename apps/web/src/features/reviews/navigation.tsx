import type { AgentAccessDomain } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import { useSearchParams } from "react-router-dom";
import { ActionButton as Button } from "@/components/action-button";
import { ApprovalHandIcon } from "@/components/icons";
import { formatSidebarCount } from "@/components/sidebar-item-meta";
import {
  SidebarFooter,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { api } from "../../api.js";
import { isLocalChatDemo } from "../texting/demo-conversation";

export const ReviewsInChat = createContext(false);

export function ReviewNavigation({
  workspace,
  footer = false,
}: {
  workspace: AgentAccessDomain;
  footer?: boolean;
}) {
  return useContext(ReviewsInChat) ? null : <ReviewButton workspace={workspace} footer={footer} />;
}

function ReviewButton({
  workspace,
  footer = false,
}: {
  workspace: AgentAccessDomain;
  footer?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const email = useQueryClient().getQueryData<{ email: string }>(["me"])?.email;
  const demo = Boolean(email && isLocalChatDemo(email));
  const query = useQuery({
    enabled: !demo,
    queryKey: ["agent-access-work-items", "navigation", workspace],
    queryFn: () => api.listAgentAccessWorkItems({ domain: workspace, limit: 10 }),
    refetchInterval: 60_000,
  });
  const count = query.data?.summary.byDomain[workspace];
  const unavailable = query.isError || query.data?.unavailableDomains.includes(workspace);
  if (!demo && !unavailable && count === 0) return null;
  const needsAttention = unavailable || (typeof count === "number" && count > 0);
  const label = demo
    ? "Open workspace decisions"
    : unavailable
      ? "Check review status"
      : typeof count === "number"
        ? `${count.toLocaleString()} ${count === 1 ? "item needs" : "items need"} review`
        : "Checking reviews…";
  const active = params.has("review");
  const open = () =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set("review", "open");
      return next;
    });
  const content = (
    <>
      <ApprovalHandIcon aria-hidden weight={active ? "Filled" : "Outline"} />
      {!demo && (
        <span aria-hidden="true" className="review-navigation__count action-count-badge">
          {unavailable ? "!" : typeof count === "number" ? formatSidebarCount(count) : "…"}
        </span>
      )}
    </>
  );
  return footer ? (
    <SidebarFooter className="review-navigation__footer">
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            aria-label={label}
            className="review-navigation action-count-trigger"
            tooltip={label}
            data-attention={needsAttention || undefined}
            onClick={open}
            isActive={active}
          >
            {content}
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarFooter>
  ) : (
    <Button
      tooltip={label}
      aria-label={label}
      className="review-navigation action-count-trigger"
      data-attention={needsAttention || undefined}
      onClick={open}
      variant="ghost"
      size="icon"
    >
      {content}
    </Button>
  );
}
