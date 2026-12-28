import type { ReactNode } from "react";

/** The app screens the public site shows; `public/brand/SOURCES.md` records where each is from. */
export type AppScreen =
  | "agents"
  | "calendar"
  | "calendar-day"
  | "finances"
  | "finances-spending"
  | "mail"
  | "mail-decisions"
  | "tasks"
  | "tasks-goals"
  | "today"
  | "today-midday";

export function screenSource(screen: AppScreen): string {
  return `/brand/screens/${screen}.webp`;
}

/** A flat phone drawn in CSS, so screens stay sharp at any size and need no frame artwork. */
export function DeviceFrame({
  className = "",
  children,
}: {
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={`device-screen ${className}`.trim()}>
      <div className="device-screen__body">{children}</div>
    </div>
  );
}

export function DeviceScreen({
  screen,
  alt,
  className,
  eager = false,
  priority = false,
}: {
  screen: AppScreen;
  alt: string;
  className?: string;
  eager?: boolean;
  priority?: boolean;
}) {
  return (
    <DeviceFrame className={className}>
      <img
        className="device-screen__capture"
        src={screenSource(screen)}
        alt={alt}
        // The intrinsic size reserves each screen's space before its image arrives.
        width={640}
        height={1385}
        decoding="async"
        loading={eager ? undefined : "lazy"}
        fetchPriority={priority ? "high" : undefined}
      />
    </DeviceFrame>
  );
}
