import type { ReactNode } from "react";

export type Device = "phone" | "laptop" | "tablet";
type Workspace = "tasks" | "mail" | "calendar" | "finances";

const devices = {
  tasks: "phone",
  mail: "laptop",
  calendar: "laptop",
  finances: "tablet",
} as const satisfies Record<Workspace, Device>;

// Intrinsic capture sizes reserve each screen's space before its image arrives.
const captures = {
  tasks: [390, 890],
  mail: [1280, 720],
  calendar: [1360, 680],
  finances: [1080, 780],
} as const satisfies Record<Workspace, readonly [number, number]>;

/** A flat device drawn in CSS, so screens stay sharp at any size and need no frame artwork. */
export function DeviceFrame({
  device,
  live = false,
  className = "",
  children,
}: {
  device: Device;
  live?: boolean;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div
      className={`device-screen device-screen--${device}${live ? " device-screen--live" : ""} ${className}`.trim()}
    >
      <div className="device-screen__body">{children}</div>
      {device === "laptop" && <span aria-hidden="true" className="device-screen__base" />}
    </div>
  );
}

export function DeviceScreen({
  workspace,
  alt,
  device = devices[workspace],
  className,
  eager = false,
  priority = false,
  children,
}: {
  workspace: Workspace;
  alt: string;
  device?: Device;
  className?: string;
  eager?: boolean;
  priority?: boolean;
  children?: ReactNode;
}) {
  return (
    <DeviceFrame device={device} live={Boolean(children)} className={className}>
      {children ? (
        <div className="device-screen__capture device-screen__live">{children}</div>
      ) : (
        <img
          className="device-screen__capture"
          src={`/brand/devices/${workspace}-premiere.jpg`}
          alt={alt}
          width={captures[workspace][0]}
          height={captures[workspace][1]}
          decoding="async"
          loading={eager ? undefined : "lazy"}
          fetchPriority={priority ? "high" : undefined}
        />
      )}
    </DeviceFrame>
  );
}
