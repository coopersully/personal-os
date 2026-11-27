import type { AgentAccessDomain } from "@personal-os/domain";
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { ArrowLeftIcon, ArrowRightIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceIcon } from "@/components/workspace-identity";

import type { ChatDecision } from "./decision-reply";

export type DecisionChoice = { label: string; disabled?: boolean; run: () => void };
export type DecisionPreview = {
  domain: AgentAccessDomain;
  title: string;
  summary: string;
  sample?: boolean;
  primary: string;
  secondary: string;
};
function FaceHeader({
  domain,
  title,
  summary,
  sample,
}: Pick<DecisionPreview, "domain" | "title" | "summary" | "sample">) {
  return (
    <CardHeader>
      <CardTitle>
        <h3 className="flex items-start gap-2">
          <WorkspaceIcon workspace={domain} size="sm" />
          {title}
        </h3>
      </CardTitle>
      {sample && <span className="text-xs text-muted-foreground">Demo example</span>}
      {summary && <CardDescription>{summary}</CardDescription>}
    </CardHeader>
  );
}
export function SwipeDecisionCard({
  domain,
  title,
  summary,
  sample,
  stacked,
  disabled,
  primary,
  secondary,
  nextCard,
  decisionId,
  replyRef,
  children,
  binary = Boolean(sample),
  primaryOnly = false,
}: {
  domain: AgentAccessDomain;
  title: string;
  summary: string;
  sample?: boolean;
  stacked: boolean;
  disabled: boolean;
  primary: DecisionChoice;
  secondary: DecisionChoice;
  children?: ReactNode;
  binary?: boolean;
  primaryOnly?: boolean;
  decisionId?: string;
  replyRef?: Ref<ChatDecision> | undefined;
  nextCard?: DecisionPreview | undefined;
}) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const animation = useRef<Animation | null>(null);
  const [settling, setSettling] = useState(false);
  useImperativeHandle(replyRef, () => ({
    id: decisionId ?? title,
    title,
    primary: primary.label,
    secondary: secondary.label,
    binary,
    run(side) {
      if (
        disabled ||
        settling ||
        animation.current ||
        (side === "primary" ? primary : secondary).disabled
      )
        return false;
      (side === "primary" ? primary : secondary).run();
      return true;
    },
  }));
  const [tilt] = useState(() => (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 0.6));
  useEffect(
    () => () => {
      animation.current?.cancel();
    },
    [],
  );
  function release(node: HTMLDivElement, choice?: DecisionChoice) {
    if (choice?.disabled || (primaryOnly && choice === secondary)) choice = undefined;
    start.current = null;
    if (animation.current) return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || !node.animate || (!offset && !choice)) {
      setOffset(0);
      choice?.run();
      return;
    }
    const sign = choice === primary ? 1 : -1;
    const target = choice ? sign * (node.offsetWidth + 36) : 0;
    const motion = node.animate(
      [
        { transform: getComputedStyle(node).transform, opacity: 1 },
        {
          transform: `translateX(${target}px) rotate(${choice ? sign * 12 : 0}deg)`,
          opacity: choice ? 0 : 1,
        },
      ],
      {
        duration: 220,
        easing: choice ? "cubic-bezier(.35,0,.85,.6)" : "cubic-bezier(.2,.85,.25,1)",
        fill: "forwards",
      },
    );
    animation.current = motion;
    setSettling(true);
    if (!choice) setOffset(0);
    motion.onfinish = () => {
      motion.cancel();
      animation.current = null;
      setSettling(false);
      setOffset(0);
      choice?.run();
    };
  }
  function reset() {
    start.current = null;
    setOffset(0);
  }
  function displacement(event: PointerEvent<HTMLDivElement>) {
    const origin = start.current;
    if (!origin || event.pointerId !== origin.id) return;
    const x = event.clientX - origin.x,
      y = event.clientY - origin.y;
    if (Math.abs(y) > 12 && Math.abs(y) >= Math.abs(x)) {
      reset();
      return;
    }
    return x;
  }
  const direction = offset > 0 ? "right" : "left";
  const OverlayArrow = offset > 0 ? ArrowRightIcon : ArrowLeftIcon;
  return (
    <div className="decision-deck" data-stacked={stacked || undefined}>
      {stacked && (
        <div
          className="decision-back"
          style={{ transform: `translateY(4px) rotate(${tilt}deg)` }}
          inert
          aria-hidden="true"
        >
          {nextCard && (
            <Card style={{ borderColor: `var(--workspace-${nextCard.domain}-accent)` }}>
              <FaceHeader {...nextCard} />
              <CardFooter className="grid grid-cols-2 gap-2">
                <Button tabIndex={-1} variant="outline" size="sm" className="decision-choice">
                  <ArrowLeftIcon />
                  {nextCard.secondary}
                </Button>
                <Button tabIndex={-1} size="sm" className="decision-choice">
                  {nextCard.primary}
                  <ArrowRightIcon />
                </Button>
              </CardFooter>
            </Card>
          )}
        </div>
      )}
      <Card
        className="decision-card"
        data-swiping={Math.abs(offset) > 3 ? direction : undefined}
        style={
          {
            "--swipe-strength": Math.min(1, Math.abs(offset) / 33),
            borderColor: `var(--workspace-${domain}-accent)`,
            ...(offset ? { transform: `translateX(${offset}px) rotate(${offset / 32}deg)` } : {}),
          } as CSSProperties
        }
        onPointerDown={(event) => {
          if (
            disabled ||
            animation.current ||
            event.button !== 0 ||
            !event.isPrimary ||
            (event.target as Element).closest("button,a,input,textarea,select,summary")
          )
            return;
          start.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const dx = displacement(event);
          if (dx !== undefined && (!primaryOnly || dx >= 0))
            setOffset(Math.max(-75, Math.min(75, dx * 0.55)));
        }}
        onPointerCancel={(event) => {
          if (start.current) release(event.currentTarget);
        }}
        onLostPointerCapture={(event) => {
          if (start.current) release(event.currentTarget);
        }}
        onPointerUp={(event) => {
          const dx = displacement(event);
          if (dx !== undefined)
            release(
              event.currentTarget,
              !disabled && Math.abs(dx) >= 60 ? (dx > 0 ? primary : secondary) : undefined,
            );
        }}
      >
        <FaceHeader domain={domain} title={title} summary={summary} sample={Boolean(sample)} />
        {children && <div className="min-w-0 px-4 pb-3">{children}</div>}
        <CardFooter className={primaryOnly ? "grid" : "grid grid-cols-2 gap-2"}>
          {!primaryOnly && (
            <Button
              className="decision-choice"
              variant="outline"
              size="sm"
              disabled={disabled || secondary.disabled || settling}
              onClick={secondary.run}
            >
              <ArrowLeftIcon aria-hidden />
              {secondary.label}
            </Button>
          )}
          <Button
            className="decision-choice"
            size="sm"
            disabled={disabled || primary.disabled || settling}
            onClick={primary.run}
          >
            {primary.label}
            <ArrowRightIcon aria-hidden />
          </Button>
        </CardFooter>
        {Math.abs(offset) > 3 && (
          <div className="decision-swipe-overlay" aria-hidden="true">
            <span>
              <OverlayArrow />
              {offset > 0 ? primary.label : secondary.label}
            </span>
          </div>
        )}
      </Card>
    </div>
  );
}
