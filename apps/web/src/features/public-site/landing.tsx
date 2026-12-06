import { useEffect, useState } from "react";
import { Button } from "../../components/ui/button.js";
import { StoryDecision } from "./cinema-decision.js";
import { type StoryId, stories, storyIds } from "./landing-stories";
import { PublicSiteLayout, publicContainer } from "./layout.js";
import { ProductPreviews } from "./product-previews.js";

let visit: StoryId | undefined;
function nextStory(id: StoryId) {
  return storyIds[(storyIds.indexOf(id) + 1) % storyIds.length] ?? storyIds[0];
}
function remember(id: StoryId) {
  visit = id;
  try {
    localStorage.setItem("nohmi.landing.story", id);
  } catch {
    /* Storage is optional. */
  }
}
export function ProductLanding() {
  const [id, setId] = useState<StoryId>("premiere");
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!visit) {
      let initial: StoryId = "premiere";
      try {
        const last = storyIds.find((key) => key === localStorage.getItem("nohmi.landing.story"));
        if (last) initial = nextStory(last);
      } catch {
        /* The first story works without storage. */
      }
      remember(initial);
    }
    setId(visit ?? "premiere");
    setLive(true);
  }, []);
  function changeExample() {
    const next = nextStory(id);
    remember(next);
    setId(next);
  }
  const story = stories[id];
  return (
    <PublicSiteLayout contentId="product-content">
      <main id="product-content" tabIndex={-1} className="public-landing">
        <section className="campaign-hero" aria-labelledby="product-heading">
          <div className={`${publicContainer} campaign-spread`}>
            <div className="campaign-intro">
              <h1 id="product-heading">a little less to keep in your head.</h1>
              <p>
                nohmi is a personal workspace for your mail, tasks, calendar, and finances. Turn an
                email into a task, find time for it, or check what’s left in your budget. Connect an
                agent to the workspaces you choose, review its suggestions, and decide what happens
                next.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild size="lg">
                  <a href="/signup">use invite code</a>
                </Button>
                <Button asChild size="lg" variant="ghost">
                  <a href="#workspaces">see the workspaces</a>
                </Button>
              </div>
            </div>
            <img
              className="campaign-photo"
              src={`/brand/${story.photo}.webp`}
              width={1400}
              height={933}
              alt={story.alt}
              fetchPriority="high"
            />
          </div>
        </section>
        <div className={publicContainer}>
          <ProductPreviews id={id} live={live} onNextExample={changeExample} />
          <section className="campaign-section campaign-example" aria-labelledby="agent-heading">
            <div>
              <h2 id="agent-heading">Review agent suggestions</h2>
              <p className="campaign-description">
                Your agent can draft a reply. Edit it, send it, or leave it for later.
              </p>
              <a className="campaign-link" href="/data-use/">
                data and agent access
              </a>
            </div>
            <div className="campaign-conversation">
              <StoryDecision key={id} decision={story.decision} />
            </div>
          </section>
          <section className="campaign-invite" aria-labelledby="invite-heading">
            <div className="grid gap-2">
              <h2 id="invite-heading">Have an invite code?</h2>
              <p className="text-muted-foreground">
                nohmi is in private beta. Use your invite code for early access.
              </p>
            </div>
            <Button asChild size="lg">
              <a href="/signup">use invite code</a>
            </Button>
          </section>
        </div>
      </main>
    </PublicSiteLayout>
  );
}
