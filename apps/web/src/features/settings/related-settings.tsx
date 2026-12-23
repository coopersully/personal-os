import {
  CloudIcon,
  type Icon,
  LockIcon,
  PlugIcon,
  SettingsIcon,
  ShieldCheckIcon,
  SparklesIcon,
  UserIcon,
} from "@/components/icons";
import { useWorkspaceAccess } from "@/navigation/access";
import { ProfileRow, ProfileSection } from "./profile-rows";
import { settingsPath } from "./settings-routes";

const icons: Record<string, Icon> = {
  setup: SparklesIcon,
  profile: UserIcon,
  security: LockIcon,
  connections: CloudIcon,
  "agent-connections": PlugIcon,
  "workspace-access": ShieldCheckIcon,
  sessions: LockIcon,
  invitations: UserIcon,
};
/** The canonical `/settings?page=…[&subpage=…]` href for a row, keeping its workspace. */
export function relatedSettingsHref(section: string, workspace?: string): string {
  const path = settingsPath(section);
  return workspace ? `${path}&${new URLSearchParams({ workspace })}` : path;
}
/** Navigation rows use arrows; chevrons are reserved for modal editors. */
export function RelatedSettings({
  title,
  items,
}: {
  title: string;
  items: Array<{ label: string; description: string; section: string; workspace?: string }>;
}) {
  const access = useWorkspaceAccess();
  const available = items.filter((item) =>
    access.opens(relatedSettingsHref(item.section, item.workspace)),
  );
  if (!available.length) return null;
  return (
    <ProfileSection title={title}>
      {available.map((item) => {
        const Icon = icons[item.section] ?? SettingsIcon;
        return (
          <ProfileRow
            key={item.section}
            label={item.label}
            ariaLabel={`Open ${item.label}`}
            icon={
              <span className="profile-destination-icon">
                <Icon weight="Filled" />
              </span>
            }
            to={relatedSettingsHref(item.section, item.workspace)}
          />
        );
      })}
    </ProfileSection>
  );
}
