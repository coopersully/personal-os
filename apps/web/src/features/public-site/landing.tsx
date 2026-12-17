import { useEffect, useState } from "react";
import { BrandMark } from "../../components/brand-marks.js";
import { ExternalLinkIcon } from "../../components/icons.js";
import { Button } from "../../components/ui/button.js";
import { MessageBubble } from "../texting/message-bubble.js";
import { AskDemo } from "./ask-demo.js";
import { DeviceFrame, DeviceScreen } from "./device-screen.js";
import { LandingGrid } from "./landing-grid.js";
import { heroReady, startLandingIntro } from "./landing-intro.js";
import { PublicSiteLayout } from "./layout.js";
import { ProductPreviews } from "./product-previews.js";
import { Waitlist } from "./waitlist.js";

const heroQuestions = [
  ["how’s my spending this month?", "which subscriptions went up since last month?"],
  ["who still needs a reply?", "what did I promise Maya in our last email?"],
  ["what changed on my calendar?", "if I keep Friday free, what needs to move?"],
  ["can I fit in a walk before dinner?", "when can I call Dad before his appointment?"],
  ["which bills are coming up?", "after rent, how much is left for the trip?"],
  ["what’s due before I leave?", "which promises in my inbox still need a task?"],
  ["can I get to dinner after my last meeting?", "what can I finish before the train leaves?"],
  ["did the hotel refund come through?", "which receipts go with last week’s trip?"],
  ["who’s waiting on me before Friday?", "what did we agree to bring on Saturday?"],
  ["which bills land before payday?", "how much did the move actually cost?"],
  ["when do Maya and I have a free evening?", "what can I move to keep Sunday open?"],
  ["did the venue ever confirm our date?", "what needs booking before the price goes up?"],
];

function HeroQuestion({ slot }: { slot: number }) {
  const [cycle, setCycle] = useState(0);
  const question = heroQuestions[(slot + cycle * 5) % heroQuestions.length]?.[cycle % 2];
  return (
    <div
      className="site-hero-question"
      aria-hidden="true"
      onAnimationIteration={(event) => {
        if (event.animationName === "question-shell") setCycle((n) => n + 1);
      }}
    >
      <MessageBubble human>
        <span className="hero-typing">
          <i />
          <i />
          <i />
        </span>
        <span className="hero-question-text">{question}</span>
      </MessageBubble>
    </div>
  );
}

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

export function ProductLanding({ playIntro = false }: { playIntro?: boolean } = {}) {
  useEffect(() => {
    if (playIntro) void startLandingIntro()?.(heroReady(document)).catch(() => {});
  }, [playIntro]);
  return (
    <PublicSiteLayout contentId="product-content">
      <main id="product-content" tabIndex={-1} className="public-landing">
        <section className="site-hero" aria-labelledby="product-heading">
          <div className="site-hero-title">
            {heroQuestions.slice(0, 6).map(([key], slot) => (
              <HeroQuestion key={key} slot={slot} />
            ))}
            <h1 id="product-heading">a little less to keep in your head.</h1>
          </div>
          <p>Mail, tasks, calendar and money in one place. Choose an agent to help with upkeep.</p>
          <Button asChild size="lg">
            <a href="#waitlist">join the waitlist</a>
          </Button>
        </section>
        <LandingGrid>
          <section key="Product overview" className="site-tile site-stage">
            <div className="site-heading site-stage__copy">
              <h2>Bring your own agent.</h2>
              <p>
                Open nohmi on your phone, tablet, or computer. Connect your agent over MCP and
                choose which workspaces it can access.
              </p>
            </div>
            <div className="site-stage__devices">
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
            <ul className="site-stage__apps" aria-label="Apps and agents with MCP">
              {[
                "ChatGPT",
                "Claude",
                "Codex",
                "Claude Code",
                "Gemini CLI",
                "Grok Build",
                "Mistral",
                "Perplexity",
                "Qwen Code",
                "Kimi Code",
                "GitHub Copilot",
                "Cursor",
                "Windsurf",
                "OpenCode",
                "Cline",
                "Kiro",
                "Antigravity",
                "Amp",
                "Goose",
                "LobeHub",
                "n8n",
              ].map((app) => (
                <li key={app}>
                  <BrandMark brand={app} decorative className="size-5" />
                  {app}
                </li>
              ))}
              <li>
                <a
                  className="site-link site-stage__external"
                  rel="external"
                  href="https://canimcp.dev/"
                >
                  &amp; more MCP clients{" "}
                  <ExternalLinkIcon aria-hidden="true" className="size-[1em]" />
                </a>
              </li>
            </ul>
          </section>

          <section
            key="One question at a time"
            className="site-tile site-split"
            aria-labelledby="ask-heading"
          >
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

          <section
            key="Nothing needs you"
            className="site-tile site-tile--ink site-split"
            aria-labelledby="glance-heading"
          >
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

          <ProductPreviews key="Workspaces" />

          {steps.map(({ title, body }, index) => (
            <article className="site-tile site-step" key={title}>
              <span className="site-label">{`0${index + 1}`}</span>
              <h2>{title}</h2>
              <p>{body}</p>
            </article>
          ))}
          <section
            key="Agent access"
            className="site-tile site-policy"
            aria-labelledby="agent-heading"
          >
            <h2 id="agent-heading">You set the access.</h2>
            <p>
              Choose what an agent can read and do, one workspace at a time. Take it back whenever
              you like.
            </p>
            <a className="site-link" href="/data-use/">
              data and agent access
            </a>
          </section>
          <section key="No hooks" className="site-tile site-policy" aria-labelledby="hooks-heading">
            <h2 id="hooks-heading">No hooks.</h2>
            <p>Skip a day without a warning or a guilt trip. Come back when you’re ready.</p>
            <a className="site-link" href="/manifesto/">
              read the manifesto
            </a>
          </section>
        </LandingGrid>
        <Waitlist />
      </main>
    </PublicSiteLayout>
  );
}
