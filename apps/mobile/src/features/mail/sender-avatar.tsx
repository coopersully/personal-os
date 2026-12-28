import type { MailAddress } from "@personal-os/domain";
import { useContext, useState } from "react";
import { Image, Text, View } from "react-native";
import { parse } from "tldts";
import { Icon } from "../../components/icons";
import { useTheme, workspaceColor } from "../../theme";
import { InboxControls } from "./inbox-controls";
import { senderInitial } from "./logic";

const personalDomains = new Set([
  "gmail.com",
  "googlemail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "yahoo.com",
  "aol.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "proton.me",
  "protonmail.com",
  "fastmail.com",
  "hey.com",
]);

/** Only the public registrable organization domain reaches the icon cache. */
export function senderIconUrl(address: string) {
  const parts = address.trim().toLowerCase().split("@");
  if (parts.length !== 2 || !parts[0] || !/^[a-z0-9.-]+$/.test(parts[1] ?? "")) return;
  const { domain, isIcann } = parse(parts[1]);
  if (!domain || !isIcann || personalDomains.has(domain)) return;
  return `https://icons.duckduckgo.com/ip3/${domain}.ico`;
}

/** A sender's own color, the same everywhere they appear. */
export function senderColor(address: string, t: ReturnType<typeof useTheme>) {
  const colors = [
    workspaceColor(t, "mail"),
    workspaceColor(t, "tasks"),
    t.information,
    t.success,
    t.warning,
  ];
  let hash = 0;
  for (const character of address.trim().toLowerCase())
    hash = (Math.imul(31, hash) + character.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length] as string;
}

export function SenderAvatar({ from, size = 38 }: { from: MailAddress; size?: number }) {
  const t = useTheme();
  const photos = useContext(InboxControls)?.photos;
  const address = from.address.trim().toLowerCase();
  const photo = photos?.get(address);
  const [failed, setFailed] = useState<readonly string[]>([]);
  const uri = [photo, senderIconUrl(address)].find(
    (src): src is string => !!src && !failed.includes(src),
  );
  const color = senderColor(from.address, t);
  const initial = senderInitial(from);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: "hidden",
        backgroundColor: `${color}24`,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {initial ? (
        <Text
          numberOfLines={1}
          // The letter is sized to its circle, which does not grow with the text size.
          maxFontSizeMultiplier={1}
          style={{ color, fontWeight: "600", fontSize: size * 0.45 }}
        >
          {initial}
        </Text>
      ) : (
        <Icon name="mail" size={18} color={color} />
      )}
      {uri && (
        <Image
          key={uri}
          accessible={false}
          source={{ uri }}
          resizeMode={uri === photo ? "cover" : "contain"}
          onError={() => setFailed((old) => (old.includes(uri) ? old : [...old, uri]))}
          style={{
            position: "absolute",
            inset: 0,
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: t.surface,
          }}
        />
      )}
    </View>
  );
}
