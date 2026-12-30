import { type ComponentProps, type ReactNode, useState } from "react";
import { InboxControls, mailViews } from "../src/features/mail/inbox-controls";

type Controls = NonNullable<ComponentProps<typeof InboxControls.Provider>["value"]>;

/** Mail's row of filters with a choice that works, as both Mail shells keep it. */
export function TestInboxControls({
  children,
  ...given
}: Partial<Omit<Controls, "chosen" | "choose">> & { children: ReactNode }) {
  const [chosen, choose] = useState("all");
  return (
    <InboxControls.Provider value={{ views: mailViews, ...given, chosen, choose }}>
      {children}
    </InboxControls.Provider>
  );
}
