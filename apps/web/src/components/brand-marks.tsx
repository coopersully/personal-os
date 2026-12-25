import { financeInstitutionBrandingSchema } from "@personal-os/domain";
import { useState } from "react";
import {
  siAmericanexpress,
  siAnthropic,
  siApple,
  siBankofamerica,
  siChase,
  siClaude,
  siClaudecode,
  siDiscover,
  siDropbox,
  siGithubcopilot,
  siGooglegemini,
  siIcloud,
  siMistralai,
  siOllama,
  siPaypal,
  siPerplexity,
  siVenmo,
  siWellsfargo,
  siX,
  siZelle,
} from "simple-icons";
import { BRAND_NAME, BRAND_PROMISE } from "../brand.js";

const ORBIT_PROMISE = BRAND_PROMISE.replace(/[.!?]+$/, "");
const ORBIT_COPY = `✦\u00A0\u00A0${ORBIT_PROMISE}\u00A0\u00A0✦\u00A0\u00A0${ORBIT_PROMISE}\u00A0\u00A0`;

/**
 * Third-party brand marks.
 *
 * Brand marks are deliberately NOT icons and never enter the reicon registry. An icon is a glyph
 * nohmi chooses to express a meaning; a brand mark is someone else's trademark, whose artwork we may
 * reproduce but not redesign. They therefore differ on every axis the icon contract governs: their
 * shape is fixed by the owner, some may not be recoloured, and none may be substituted for a
 * similar-looking glyph. This module is the only place in the application allowed to contain inline
 * `<svg>` markup, which `scripts/check-icon-contract.mjs` enforces.
 *
 * Artwork comes from `simple-icons` (CC0-1.0) except where an owner's guidelines require their own
 * asset. simple-icons' CC0 licence covers the path data, not trademark rights: see its
 * DISCLAIMER.md. Every entry below records where its artwork came from.
 *
 * A brand with no entry renders a neutral monogram rather than an approximation. Never hand-draw a
 * trademark to fill a gap.
 */

type BrandMark = {
  /** Human-readable brand name, used for the accessible name. */
  title: string;
  /** 24x24 path data, or a full element for marks that carry required colors. */
  render: () => React.ReactElement;
};

/** simple-icons ships single-path monochrome artwork on a 24x24 grid. */
function monochrome(icon: { title: string; path: string }): BrandMark {
  return {
    title: icon.title,
    render: () => <path d={icon.path} fill="currentColor" />,
  };
}

// SVG artwork from @lobehub/icons-static-svg 1.107.0 (MIT, public/brand/mcp/LICENSE).
function clientMark(title: string, file: string): BrandMark {
  return {
    title,
    render: () => <use href={`/brand/mcp/${file}.svg#mark`} width="24" height="24" />,
  };
}

/**
 * Google requires its own multi-colour asset. Its branding guidelines forbid a monochrome "G" and
 * forbid changing the mark's colors, so `simple-icons`' single-path monochrome Google entry cannot
 * be used here and this artwork stays vendored.
 * Source: https://developers.google.com/identity/branding-guidelines
 */
const googleMark: BrandMark = {
  title: "Google",
  render: () => (
    <>
      <path
        fill="#4285f4"
        d="M21.35 12.28c0-.78-.07-1.53-.2-2.25H12v4.26h5.23a4.47 4.47 0 0 1-1.94 2.93v2.77h3.15c1.84-1.69 2.91-4.18 2.91-7.71Z"
      />
      <path
        fill="#34a853"
        d="M12 22c2.63 0 4.84-.87 6.45-2.36l-3.15-2.77c-.87.58-1.99.93-3.3.93-2.54 0-4.69-1.72-5.46-4.03H3.29v2.84A10 10 0 0 0 12 22Z"
      />
      <path
        fill="#fbbc05"
        d="M6.54 13.77A6 6 0 0 1 6.23 12c0-.62.11-1.21.31-1.77V7.39H3.29A10 10 0 0 0 2 12c0 1.61.39 3.13 1.29 4.61l3.25-2.84Z"
      />
      <path
        fill="#ea4335"
        d="M12 6.2c1.43 0 2.71.49 3.72 1.45l2.79-2.79C16.83 3.29 14.63 2 12 2a10 10 0 0 0-8.71 5.39l3.25 2.84C7.31 7.92 9.46 6.2 12 6.2Z"
      />
    </>
  ),
};

/**
 * Keys are lower-cased provider identifiers and connected-client names.
 *
 * Deliberately absent: Microsoft, Slack, and Plaid. simple-icons removes brands at
 * their owner's request — Microsoft required that only approved, unedited assets be used — so no
 * CC0 artwork exists for them. They render the monogram fallback until we have artwork we are
 * entitled to ship.
 */
const brandMarks: Record<string, BrandMark> = {
  chatgpt: clientMark("ChatGPT", "openai"),
  codex: clientMark("Codex", "codex"),
  "gemini cli": clientMark("Gemini CLI", "geminicli"),
  "grok build": clientMark("Grok Build", "grok"),
  "kimi code": clientMark("Kimi Code", "kimi"),
  "qwen code": clientMark("Qwen Code", "qwen"),
  cursor: clientMark("Cursor", "cursor"),
  windsurf: clientMark("Windsurf", "windsurf"),
  cline: clientMark("Cline", "cline"),
  opencode: clientMark("OpenCode", "opencode"),
  kiro: clientMark("Kiro", "kiro"),
  goose: clientMark("Goose", "goose"),
  antigravity: clientMark("Antigravity", "antigravity"),
  amp: clientMark("Amp", "amp"),
  lobehub: clientMark("LobeHub", "lobehub"),
  n8n: clientMark("n8n", "n8n"),
  // Institution fallbacks from the installed simple-icons release. Provider PNGs take precedence.
  "american express": monochrome(siAmericanexpress),
  amex: monochrome(siAmericanexpress),
  "bank of america": monochrome(siBankofamerica),
  chase: monochrome(siChase),
  "jpmorgan chase": monochrome(siChase),
  discover: monochrome(siDiscover),
  dropbox: monochrome(siDropbox),
  "wells fargo": monochrome(siWellsfargo),
  anthropic: monochrome(siAnthropic),
  apple: monochrome(siApple),
  claude: monochrome(siClaude),
  "claude code": monochrome(siClaudecode),
  "claude desktop": monochrome(siClaude),
  copilot: monochrome(siGithubcopilot),
  gemini: monochrome(siGooglegemini),
  "github copilot": monochrome(siGithubcopilot),
  google: googleMark,
  "google gemini": monochrome(siGooglegemini),
  icloud: monochrome(siIcloud),
  mistral: monochrome(siMistralai),
  ollama: monochrome(siOllama),
  paypal: monochrome(siPaypal),
  perplexity: monochrome(siPerplexity),
  venmo: monochrome(siVenmo),
  x: monochrome(siX),
  zelle: monochrome(siZelle),
};

export function hasBrandMark(brand: string) {
  return lookupBrandMark(brand) !== undefined;
}

export function brandTitle(brand: string) {
  return lookupBrandMark(brand)?.title;
}

function lookupBrandMark(brand: string) {
  const key = normalize(brand);
  return Object.hasOwn(brandMarks, key) ? brandMarks[key] : undefined;
}

function normalize(brand: string) {
  return brand.trim().toLowerCase();
}

/**
 * Renders a brand's mark, or a neutral monogram when we have no artwork we may ship.
 *
 * `label` overrides the accessible name; pass the surrounding context, such as "Google calendar".
 * Set `decorative` when an adjacent visible label already names the brand, so the mark is not
 * announced twice.
 */
export function BrandMark({
  brand,
  className,
  decorative = false,
  label,
  imageUrl,
}: {
  imageUrl?: string | null;
  brand: string;
  className?: string;
  decorative?: boolean;
  label?: string;
}) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const validImage = financeInstitutionBrandingSchema.shape.logo.safeParse(imageUrl);
  const mark = lookupBrandMark(brand);
  const name = label ?? mark?.title ?? brand;
  const monogram = brand.trim().slice(0, 1).toUpperCase() || "?";

  if (validImage.success && validImage.data && failedImage !== validImage.data) {
    const source = validImage.data;
    return (
      <img
        src={source}
        alt={decorative ? "" : name}
        aria-hidden={decorative || undefined}
        className={className}
        onError={() => setFailedImage(source)}
      />
    );
  }
  if (!mark) {
    return decorative ? (
      <span aria-hidden="true" className={className} data-brand-monogram="">
        {monogram}
      </span>
    ) : (
      <span aria-label={name} className={className} data-brand-monogram="" role="img" title={name}>
        {monogram}
      </span>
    );
  }
  // The `<title>` element supplies the native tooltip; `aria-label` supplies the accessible name.
  return decorative ? (
    <svg
      aria-hidden="true"
      className={className}
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
    >
      {mark.render()}
    </svg>
  ) : (
    <svg
      aria-label={name}
      className={className}
      role="img"
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
    >
      <title>{name}</title>
      {mark.render()}
    </svg>
  );
}

export function PersonalOsBrandMark({
  auth = false,
  compact = false,
  symbol = false,
}: {
  auth?: boolean;
  compact?: boolean;
  symbol?: boolean;
}) {
  if (symbol) {
    return <img alt={BRAND_NAME} className="brand-symbol" src="/icon.svg" />;
  }

  if (auth) {
    return (
      <span aria-label={BRAND_NAME} className="auth-brand-graphic" role="img">
        <svg aria-hidden="true" className="auth-brand-graphic__orbit" viewBox="0 0 100 100">
          <defs>
            <path
              d="M 5,50 A 45,45 0 0,1 95,50 A 45,45 0 0,1 5,50"
              id="auth-brand-graphic-orbit-circle"
            />
          </defs>
          <text className="auth-brand-graphic__orbit-text">
            <textPath
              href="#auth-brand-graphic-orbit-circle"
              lengthAdjust="spacing"
              textLength="282.743"
            >
              {ORBIT_COPY}
            </textPath>
          </text>
        </svg>
        <img alt="" className="auth-brand-graphic__frame" src="/icon.svg" />
      </span>
    );
  }

  if (compact) {
    return <img alt={BRAND_NAME} className="brand-mark--compact" src="/icon.svg" />;
  }

  return <span className="brand-wordmark" role="img" aria-label={BRAND_NAME} />;
}
