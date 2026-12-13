import type { AgentAccessDomain } from "@personal-os/domain";
import type { Ref } from "react";
import { CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceIcon } from "@/components/workspace-identity";
export function DecisionHeader({
  heading,
  hidden,
  domain,
  title,
  summary,
  sample,
}: {
  domain: AgentAccessDomain;
  title: string;
  summary: string;
  sample?: boolean;
  heading?: Ref<HTMLHeadingElement>;
  hidden?: boolean;
}) {
  return (
    <CardHeader className={hidden ? "sr-only" : undefined}>
      <CardTitle>
        <h3
          ref={heading}
          tabIndex={heading ? -1 : undefined}
          className="flex items-start gap-2 outline-none"
        >
          <WorkspaceIcon workspace={domain} size="sm" />
          <span className="decision-title">{title}</span>
        </h3>
      </CardTitle>
      {sample && <span className="text-xs text-muted-foreground">Demo example</span>}
      {summary && <CardDescription>{summary}</CardDescription>}
    </CardHeader>
  );
}
