import { isValidElement, type PropsWithChildren } from "react";
import type { DetailBarProps } from "../src/components/workspace-bar";

/** The iPhone header over a pushed page, as plain buttons: Back, its title and every "…" row. */
export function WorkspaceChrome({
  detail,
  children,
}: PropsWithChildren<{ detail?: DetailBarProps }>) {
  return (
    <div>
      {detail && (
        <header>
          <button type="button" aria-label="Back" onClick={detail.onBack} />
          <h1>{detail.title}</h1>
          {detail.menu?.map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={action.disabled}
              onClick={action.onPress}
            >
              {action.label}
            </button>
          ))}
          {isValidElement(detail.trailing) && detail.trailing}
        </header>
      )}
      {children}
    </div>
  );
}
