import { Button } from "../../components/ui/button.js";
import { CinemaDecision } from "./cinema-decision.js";
import { PublicSiteLayout, publicContainer } from "./layout.js";
import { ProductPreviews } from "./product-previews.js";

export function ProductLanding() {
  return (
    <PublicSiteLayout contentId="product-content">
      <main id="product-content" tabIndex={-1} className="public-landing">
        <section className="campaign-hero" aria-labelledby="product-heading">
          <div className={`${publicContainer} campaign-spread`}>
            <div className="campaign-intro">
              <h1 id="product-heading">a little less to keep in your head.</h1>
              <p>
                Keep your mail, tasks, calendar, and finances together. Choose where an agent can
                help.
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
              src="/brand/pottery.webp"
              width={1400}
              height={933}
              alt="A potter shapes the rim of a vessel on the wheel."
              fetchPriority="high"
            />
          </div>
        </section>
        <div className={publicContainer}>
          <ProductPreviews />
          <section className="campaign-section campaign-example" aria-labelledby="agent-heading">
            <div>
              <h2 id="agent-heading">You set the access.</h2>
              <p className="campaign-description">
                You choose what your agent can access. You can revoke access at any time.
              </p>
              <a className="campaign-link" href="/data-use/">
                data and agent access
              </a>
            </div>
            <div className="campaign-conversation">
              <CinemaDecision />
            </div>
          </section>
          <section className="campaign-invite" aria-labelledby="invite-heading">
            <h2 id="invite-heading">Have an invite code?</h2>
            <Button asChild size="lg">
              <a href="/signup">use invite code</a>
            </Button>
          </section>
        </div>
      </main>
    </PublicSiteLayout>
  );
}
