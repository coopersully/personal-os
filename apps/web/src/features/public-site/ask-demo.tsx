import { useEffect, useState } from "react";

const outcomes = {
  kept: "Figma is in Subscriptions.",
  skipped: "Left as a one-off charge.",
} as const;

/** One yes or no, drawn as the app draws it, with undo beside the result. */
export function AskDemo() {
  const [answer, setAnswer] = useState<keyof typeof outcomes | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <div className="ask-demo">
      <img src="/brand/screens/finances-sky.webp" alt="" width={640} height={666} loading="lazy" />
      <div className="ask-demo__sheet">
        <div className="ask-demo__stack">
          <div className="ask-demo__card" aria-live="polite">
            <p className="ask-demo__from">Finances</p>
            {answer ? (
              <>
                <p className="ask-demo__question">{outcomes[answer]}</p>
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
                <p className="ask-demo__question">Is Figma a subscription?</p>
                <p>$19.99 on the 4th, six months in a row.</p>
                <div className="ask-demo__choices">
                  <button
                    type="button"
                    className="ask-demo__button ask-demo__button--quiet"
                    disabled={!ready}
                    onClick={() => setAnswer("skipped")}
                  >
                    No
                  </button>
                  <button
                    type="button"
                    className="ask-demo__button"
                    disabled={!ready}
                    onClick={() => setAnswer("kept")}
                  >
                    Yes
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
