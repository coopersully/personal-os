import type { ReactNode } from "react";

const devices = { tasks: "phone", mail: "laptop", calendar: "laptop", finances: "tablet" } as const;

export function DeviceScreen({
  workspace,
  alt,
  children,
}: {
  workspace: keyof typeof devices;
  alt: string;
  children?: ReactNode;
}) {
  const device = devices[workspace];
  return (
    <div
      className={`device-screen device-screen--${device}${children ? " device-screen--live" : ""}`}
    >
      {children ? (
        <div className="device-screen__capture device-screen__live">{children}</div>
      ) : (
        <img
          className="device-screen__capture"
          src={`/brand/devices/${workspace}-premiere.jpg`}
          alt={alt}
          loading="lazy"
        />
      )}
      <img
        className="device-screen__frame"
        src={`/brand/devices/${device}-v2.webp`}
        alt=""
        width={device === "phone" ? 1024 : 1536}
        height={device === "phone" ? 1536 : 1024}
      />
    </div>
  );
}
