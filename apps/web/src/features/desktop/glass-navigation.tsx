import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ChevronDownIcon } from "@/components/icons";
import { settingsPath } from "../settings/settings-routes";
import { installGlass, presentGlass } from "./glass";
import "./glass.css";

type Page = { label: string; path: string; id: string };
const account = [
  { label: "Profile", path: settingsPath("profile") },
  { label: "Security", path: settingsPath("security") },
  { label: "Desktop settings", path: settingsPath("desktop") },
];

function Menu({ label, items }: { label: string; items: { label: string; path: string }[] }) {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <button
      type="button"
      className="mac-menu"
      aria-haspopup="menu"
      onClick={async (event) => {
        const button = event.currentTarget;
        const { left, bottom } = button.getBoundingClientRect();
        try {
          const { index } = await presentGlass({
            menu: items.map((item) => item.label),
            selected: items.findIndex((item) => item.path === location.pathname + location.search),
            x: left,
            y: bottom + 4,
          });
          const chosen = items[index ?? -1];
          if (chosen && button.isConnected) navigate(chosen.path);
        } catch {
          toast.error("Couldn’t open the menu");
        }
      }}
    >
      {label}
      <ChevronDownIcon aria-hidden="true" className="size-3" />
    </button>
  );
}

export function GlassNavigation({
  workspaces,
  pages,
  selected,
}: {
  workspaces: Page[];
  pages: Page[];
  selected: string;
}) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if ("__TAURI_INTERNALS__" in window && navigator.platform.startsWith("Mac"))
      return installGlass(setAvailable);
  }, []);
  if (!available) return null;
  return (
    <nav className="mac-toolbar" aria-label="Mac navigation">
      <Menu
        label="Workspaces"
        items={[
          ...workspaces,
          { label: "Messages", path: "/messages" },
          { label: "Settings", path: "/settings" },
        ]}
      />
      {pages.length > 1 ? (
        <div className="mac-sections">
          {pages.map((page) => (
            <Link
              key={page.id}
              aria-current={selected === page.id ? "page" : undefined}
              to={page.path}
            >
              {page.label}
            </Link>
          ))}
        </div>
      ) : (
        <span />
      )}
      <Menu label="Account" items={account} />
    </nav>
  );
}
