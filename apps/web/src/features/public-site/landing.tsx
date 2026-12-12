import { Button } from "../../components/ui/button.js";
import { AskDemo } from "./ask-demo.js";
import { DeviceFrame, DeviceScreen } from "./device-screen.js";
import { PublicSiteLayout } from "./layout.js";
import { ProductPreviews } from "./product-previews.js";

const steps = [
  {
    title: "Connect once.",
    body: "Bring in your mail, calendars and accounts. Each workspace has its own short setup.",
  },
  {
    title: "Agents do the upkeep.",
    body: "An agent you choose sorts, files and plans, then shows you what it did.",
  },
  {
    title: "You answer yes or no.",
    body: "When something needs you, it arrives as one question with the recommended answer first.",
  },
];

export function ProductLanding() {
  return (
    <PublicSiteLayout contentId="product-content">
      <main id="product-content" tabIndex={-1} className="public-landing">
        <section className="site-hero" aria-labelledby="product-heading">
          <h1 id="product-heading">a little less to keep in your head.</h1>
          <p>Mail, tasks, calendar and money in one place. Agents do the upkeep.</p>
          <Button asChild size="lg">
            <a href="/signup">use invite code</a>
          </Button>
          <div className="site-tile site-stage">
            <DeviceScreen
              workspace="finances"
              device="tablet"
              alt=""
              eager
              className="site-stage__tablet"
            />
            <DeviceScreen
              workspace="mail"
              device="laptop"
              alt="The Mail workspace on a laptop, with Finances on a tablet and Tasks on a phone."
              eager
              priority
              className="site-stage__laptop"
            />
            <DeviceScreen
              workspace="tasks"
              device="phone"
              alt=""
              eager
              className="site-stage__phone"
            />
          </div>
        </section>

        <section className="site-tile site-split" aria-labelledby="ask-heading">
          <div className="site-split__copy">
            <p className="site-label">the ask · example</p>
            <h2 id="ask-heading">One question at a time.</h2>
            <p>Every ask is a yes or no, with the answer nohmi would pick listed first.</p>
          </div>
          <div className="site-split__object">
            <DeviceFrame device="phone" live>
              <div className="device-screen__capture">
                <AskDemo />
              </div>
            </DeviceFrame>
          </div>
        </section>

        <section className="site-tile site-tile--ink site-split" aria-labelledby="glance-heading">
          <div className="site-split__object">
            <DeviceFrame device="phone">
              <div
                className="device-screen__capture lock-glance"
                role="img"
                aria-label="A lock screen at 2:10 with one nohmi notification: Nothing needs you. 14 emails sorted, 3 charges filed."
              >
                <span className="lock-glance__date">Saturday, December 5</span>
                <span className="lock-glance__time">2:10</span>
                <span className="lock-glance__note">
                  <span>nohmi · now</span>
                  <strong>Nothing needs you.</strong>
                  <span>14 emails sorted, 3 charges filed.</span>
                </span>
              </div>
            </DeviceFrame>
          </div>
          <div className="site-split__copy">
            <p className="site-label">the glance · example</p>
            <h2 id="glance-heading">Nothing needs you.</h2>
            <p>
              The best answer is one you never open the app for. nohmi shows what it handled and
              says what it couldn’t.
            </p>
          </div>
        </section>

        <ProductPreviews />

        <section className="site-steps" aria-labelledby="steps-heading">
          <h2 id="steps-heading" className="sr-only">
            How it works
          </h2>
          <ol>
            {steps.map(({ title, body }, index) => (
              <li className="site-tile" key={title}>
                <span className="site-label">{`0${index + 1}`}</span>
                <h3>{title}</h3>
                <p>{body}</p>
              </li>
            ))}
          </ol>
        </section>

        <div className="site-pair">
          <section className="site-tile" aria-labelledby="agent-heading">
            <h2 id="agent-heading">You set the access.</h2>
            <p>
              Choose what an agent can read and do, one workspace at a time. Take it back whenever
              you like.
            </p>
            <a className="site-link" href="/data-use/">
              data and agent access
            </a>
          </section>
          <section className="site-tile" aria-labelledby="hooks-heading">
            <h2 id="hooks-heading">No hooks.</h2>
            <p>No streaks, no red badges, no guilt. Skipping a day costs you nothing.</p>
            <a className="site-link" href="/manifesto/">
              read the manifesto
            </a>
          </section>
        </div>

        <figure className="site-photo">
          <img
            src="/brand/pottery.webp"
            width={1400}
            height={933}
            alt="A potter shapes the rim of a vessel on the wheel."
            loading="lazy"
            decoding="async"
          />
          <figcaption>Saturday, 2:10 PM. Nothing needs you.</figcaption>
        </figure>

        <section className="site-invite" aria-labelledby="invite-heading">
          <h2 id="invite-heading">have an invite code?</h2>
          <Button asChild size="lg">
            <a href="/signup">use invite code</a>
          </Button>
          <p className="site-label">
            nohmi is in alpha. Some of what’s shown here is where it’s headed.
          </p>
        </section>
      </main>
    </PublicSiteLayout>
  );
}
