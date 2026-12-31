import { useEffect, useState } from "react";
import { getItemAsync, setItemAsync } from "../../components/device-storage";

/**
 * Whether Mail's Chat is in the bar, from the first frame it can: as it was last time, until nohmi
 * has answered. Otherwise a page that arrives late moves the ones beside it.
 */
export function useChatInBar(owner: string | undefined, known: boolean, now: boolean) {
  const key = owner && `personal-os.mail.bar-pages.v1.${owner}`;
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    let current = true;
    void getItemAsync(key)
      .catch(() => null)
      .then((saved) => {
        if (current) setLast(saved);
      });
    return () => {
      current = false;
    };
  }, [key]);
  useEffect(() => {
    // A device that can't save it only shows the page later next time.
    if (key && known) void Promise.resolve(setItemAsync(key, String(Number(now)))).catch(() => {});
  }, [key, known, now]);
  // An older version wrote a second digit, for a page that is now always there.
  return now || (!known && last?.[0] === "1");
}
