import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { ActionButton as Button } from "@/components/action-button";
import { InfoIcon } from "@/components/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export const ChatInfoSlot = createContext<HTMLElement | null>(null);

export function ChatInfo({ children }: { children?: ReactNode }) {
  const slot = useContext(ChatInfoSlot);
  const info = (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Chat information">
          <InfoIcon aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid gap-3 text-sm">
        {children}
        <Link to="/settings?page=texting">Texting settings</Link>
        <Link to="/settings?page=security&subpage=workspace-access">Agent settings</Link>
        <a
          href="https://github.com/coopersully/personal-os/blob/main/docs/product/texting-operations.md"
          target="_blank"
          rel="noreferrer"
        >
          Texting documentation
        </a>
      </PopoverContent>
    </Popover>
  );
  return slot ? createPortal(info, slot) : <div className="flex justify-end">{info}</div>;
}
