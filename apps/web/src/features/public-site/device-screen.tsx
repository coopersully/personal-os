import type { ReactNode } from "react";

export type Device = "phone" | "laptop" | "tablet";
type Workspace = "tasks" | "mail" | "calendar" | "finances";

const devices = {
  tasks: "phone",
  mail: "laptop",
  calendar: "laptop",
  finances: "tablet",
} as const satisfies Record<Workspace, Device>;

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
  children,
}: {
  workspace: Workspace;
  alt: string;
  device?: Device;
  className?: string;
  eager?: boolean;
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
          loading={eager ? undefined : "lazy"}
        />
      )}
    </DeviceFrame>
  );
}
