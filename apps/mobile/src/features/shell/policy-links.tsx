import { Pressable, StyleSheet, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { publicDocumentUrl } from "../../lib/public-documents";
import { spacing, useTheme } from "../../theme";
import { isDesktopHost, openDesktopUrl } from "./desktop-host";

/**
 * The public documents every signed-out screen links to, as the web `AuthFooter` does. They are
 * static pages on the public site, so each opens as its own document rather than through the
 * router.
 */
export const policyLinks = [
  { href: "/about/", label: "About" },
  { href: "/docs/", label: "Docs" },
  { href: "/support/", label: "Support" },
  { href: "/privacy/", label: "Privacy Policy" },
  { href: "/terms/", label: "Terms of Use" },
  { href: "/data-use/", label: "Data Use" },
  { href: "/sms/", label: "SMS Policy" },
] as const;

/**
 * Opens a public document on the public site, since a development server or another app origin
 * does not serve it. In the Mac app it opens in the system browser so the app document stays.
 */
export function openPolicyDocument(href: string) {
  const url = publicDocumentUrl(href);
  if (isDesktopHost()) {
    openDesktopUrl(url).catch(() =>
      actionToast("Open page").error("Couldn’t open the page in your browser. Try again."),
    );
    return;
  }
  window.location.assign(url);
}

export function PolicyLinks({ open = openPolicyDocument }: { open?: (href: string) => void }) {
  const t = useTheme();
  return (
    <View role="navigation" aria-label="About nohmi and policies">
      <View style={styles.row}>
        {policyLinks.map((link) => (
          <Pressable
            key={link.href}
            accessibilityRole="link"
            accessibilityLabel={link.label}
            onPress={() => open(link.href)}
            style={styles.link}
          >
            <Text style={[styles.label, { color: t.secondary }]}>{link.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: spacing.md,
    rowGap: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  link: { paddingVertical: spacing.xs },
  label: { fontSize: 14 },
});
