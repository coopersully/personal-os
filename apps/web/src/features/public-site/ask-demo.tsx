import { useEffect, useState } from "react";

const outcomes = {
  kept: "Kept in Subscriptions.",
  removed: "Removed from Subscriptions.",
} as const;

/** One yes or no with the recommended answer first, and undo beside the result. */
export function AskDemo() {
  const [answer, setAnswer] = useState<keyof typeof outcomes | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <div className="ask-demo">
      <p className="ask-demo__title">Finances</p>
      <p className="ask-demo__run">Morning upkeep · 8:02 AM</p>
      <div className="ask-demo__card" aria-live="polite">
        {answer ? (
          <>
            <p>{outcomes[answer]}</p>
            <button
              type="button"
              className="ask-demo__button ask-demo__button--quiet"
              onClick={() => setAnswer(null)}
            >
              Undo
            </button>
          </>
        ) : (
          <>
            <p>Spotify went up to $11.99. Keep it in Subscriptions?</p>
            <div className="ask-demo__choices">
              <button
                type="button"
                className="ask-demo__button"
                disabled={!ready}
                onClick={() => setAnswer("kept")}
              >
                Keep it
              </button>
              <button
                type="button"
                className="ask-demo__button ask-demo__button--quiet"
                disabled={!ready}
                onClick={() => setAnswer("removed")}
              >
                No
              </button>
            </div>
          </>
        )}
      </div>
      <p className="ask-demo__run">3 charges filed. Nothing else needs you.</p>
    </div>
  );
}
