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
  viewBox?: string;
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

// OpenAI's supplied Blossom, including its original clear space. https://openai.com/brand/
const blossom: BrandMark = {
  title: "OpenAI",
  viewBox: "0 0 716 716",
  render: () => (
    <path
      d="M508.749 317.399C516.777 287.314 508.991 253.884 485.389 230.282C461.788 206.681 428.36 198.895 398.273 206.923C376.231 184.928 343.39 174.956 311.148 183.596C278.906 192.234 255.45 217.292 247.36 247.361C217.291 255.451 192.233 278.91 183.595 311.149C174.957 343.391 184.927 376.232 206.924 398.274C198.896 428.359 206.683 461.789 230.284 485.391C253.885 508.992 287.313 516.779 317.401 508.75C339.442 530.745 372.286 540.717 404.525 532.079C436.767 523.441 460.223 498.384 468.313 468.315C498.383 460.224 523.44 436.766 532.078 404.526C540.716 372.285 530.747 339.443 508.749 317.402V317.399ZM470.899 244.776C486.892 260.77 493.488 282.601 490.687 303.412L415.577 260.046C412.411 258.218 408.509 258.218 405.345 260.046L317.401 310.82V277.526C317.401 275.191 318.652 273.005 320.676 271.837L387.644 233.174C414.178 218.353 448.346 222.223 470.901 244.776H470.899ZM357.837 311.144L398.275 334.491V381.185L357.837 404.532L317.398 381.185V334.491L357.837 311.144ZM264.776 269.693C265.207 239.305 285.644 211.649 316.453 203.393C338.3 197.54 360.505 202.744 377.127 215.573L302.014 258.937C298.848 260.764 296.898 264.144 296.898 267.798V369.346L268.065 352.699C266.043 351.531 264.776 349.353 264.776 347.017V269.691V269.693ZM203.391 316.454C209.244 294.608 224.854 277.978 244.276 269.999V356.73C244.276 360.384 246.226 363.763 249.392 365.591L337.337 416.365L308.503 433.013C306.481 434.181 303.961 434.188 301.939 433.02L234.971 394.357C208.868 378.789 195.138 347.261 203.391 316.454ZM244.775 470.9C228.781 454.906 222.186 433.075 224.986 412.264L300.096 455.63C303.263 457.457 307.164 457.457 310.328 455.63L398.273 404.856V438.149C398.273 440.485 397.022 442.671 394.997 443.839L328.029 482.502C301.495 497.322 267.327 493.452 244.772 470.9H244.775ZM450.897 445.982C450.466 476.371 430.029 504.027 399.22 512.283C377.373 518.136 355.168 512.932 338.547 500.102L413.659 456.738C416.826 454.911 418.775 451.532 418.775 447.877V346.329L447.609 362.977C449.631 364.145 450.897 366.323 450.897 368.659V445.985V445.982ZM512.282 399.221C506.429 421.068 490.819 437.697 471.397 445.676V358.946C471.397 355.292 469.448 351.912 466.281 350.085L378.336 299.311L407.17 282.663C409.192 281.495 411.712 281.487 413.734 282.655L480.702 321.318C506.805 336.887 520.536 368.415 512.282 399.221Z"
      style={{ fill: "light-dark(black, white)" }}
    />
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
  // Institution fallbacks from the installed simple-icons release. Provider PNGs take precedence.
  "american express": monochrome(siAmericanexpress),
  amex: monochrome(siAmericanexpress),
  "bank of america": monochrome(siBankofamerica),
  chase: monochrome(siChase),
  "jpmorgan chase": monochrome(siChase),
  discover: monochrome(siDiscover),
  "wells fargo": monochrome(siWellsfargo),
  openai: blossom,
  chatgpt: { ...blossom, title: "ChatGPT" },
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
      viewBox={mark.viewBox ?? "0 0 24 24"}
      xmlns="http://www.w3.org/2000/svg"
    >
      {mark.render()}
    </svg>
  ) : (
    <svg
      aria-label={name}
      className={className}
      role="img"
      viewBox={mark.viewBox ?? "0 0 24 24"}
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

  return <span className="brand-wordmark">{BRAND_NAME}</span>;
}
