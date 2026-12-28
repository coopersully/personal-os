import { useEffect, useState } from "react";
import { getItemAsync, setItemAsync } from "../../components/device-storage";

/** Which of Mail's pages that come and go are in the bar. */
export type BarPages = { chat: boolean; decisions: boolean };

const written = ({ chat, decisions }: BarPages) => `${Number(chat)}${Number(decisions)}`;

/**
 * Mail's pages in the bar from the first frame it can: the ones that were there last time, until
 * nohmi has answered. Otherwise a page that arrives late moves the ones beside it.
 */
export function useBarPages(owner: string | undefined, known: boolean, now: BarPages): BarPages {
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
  const value = written(now);
  useEffect(() => {
    // A device that can't save it only shows the pages later next time.
    if (key && known) void Promise.resolve(setItemAsync(key, value)).catch(() => {});
  }, [key, known, value]);
  if (known || !last) return now;
  return { chat: now.chat || last[0] === "1", decisions: now.decisions || last[1] === "1" };
}
