import { type ReactNode, useId } from "react";
import { SettingsControlsContext } from "@/components/settings-controls-context";
import { Card, CardAction, CardContent, CardHeader } from "@/components/ui/card";

/** A settings page the web host draws inside the Expo shell's Settings frame. */
export function SettingsPageLayout({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <div className="settings-page">
      <section className="settings-panel" aria-labelledby={headingId}>
        <h1 className="settings-page__title" id={headingId}>
          {title}
        </h1>
        <SettingsControlsContext.Provider value={true}>{children}</SettingsControlsContext.Provider>
      </section>
    </div>
  );
}

/** A shared shadcn Card composition; feature modules still own fields and mutations. */
export function SettingsSection({
  description,
  action,
  children,
  title,
  layout = "content",
  headerContent,
  headerAside,
  icon,
}: {
  layout?: "rows" | "content";
  headerContent?: ReactNode;
  headerAside?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  description?: string;
  title: string;
}) {
  const headingId = useId();
  const hasHeader = Boolean(icon || headerAside);
  return (
    <section className="settings-subsection" aria-labelledby={headingId}>
      {!hasHeader ? (
        <div className="settings-subsection__label">
          <h2 id={headingId}>{title}</h2>
          {action ? <CardAction>{action}</CardAction> : null}
        </div>
      ) : null}
      <Card
        className={
          layout === "rows"
            ? "settings-section settings-section--rows gap-0 py-0"
            : "settings-section"
        }
      >
        {hasHeader ? (
          <CardHeader className="settings-subsection__header flex flex-row items-start gap-3 p-4">
            {icon ? (
              <span className="settings-subsection__icon" aria-hidden="true">
                {icon}
              </span>
            ) : null}
            <div className="min-w-0 flex-1 space-y-1">
              <h2 id={headingId} className="text-sm font-semibold">
                {title}
              </h2>
              {description ? (
                <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
              ) : null}
              {headerContent}
            </div>
            {headerAside}
            {action ? <CardAction>{action}</CardAction> : null}
          </CardHeader>
        ) : null}
        <CardContent
          className={
            layout === "rows"
              ? "settings-section__body settings-section__body--rows p-0"
              : "settings-section__body"
          }
        >
          {children}
        </CardContent>
      </Card>
    </section>
  );
}

/** Adapt to the content width, including a collapsed/expanded application sidebar. */
export function SettingsBento({
  children,
  primaryFirst = false,
}: {
  children: ReactNode;
  primaryFirst?: boolean;
}) {
  return (
    <div className="settings-stack" data-primary-first={primaryFirst}>
      {children}
    </div>
  );
}
