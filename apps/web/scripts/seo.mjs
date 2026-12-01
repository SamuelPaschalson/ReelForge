// Build step after `vite build`: writes crawlable HTML for every public page,
// plus robots.txt, sitemap.xml, manifest.webmanifest, llms.txt and 404.html.
//
//   SITE_URL=https://your-domain.com npm run build
//
// Home, /privacy and /terms are the app shell with their own meta tags (and
// real text in the page for crawlers); the feature pages are fast, static
// pages with no app bundle at all.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { HOME, PAGES, PLANS, PRICING_PAGE } from "../seo/pages.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(here, "..", "dist");
const SITE = (process.env.SITE_URL || "https://rindrow.com").replace(/\/+$/, "");
const TODAY = new Date().toISOString().slice(0, 10);
const OG_IMAGE = `${SITE}/brand/og-image.jpg`;

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;
const url = (p) => (p === "/" ? `${SITE}/` : `${SITE}${p}`);

// ------------------------------------------------------------------ structured data
const ORG = {
  "@type": "Organization", "@id": `${SITE}/#org`, name: "RinDrow", url: `${SITE}/`,
  logo: `${SITE}/brand/favicon-192.png`,
};
const APP = {
  "@type": "SoftwareApplication", "@id": `${SITE}/#app`, name: "RinDrow", url: `${SITE}/`,
  applicationCategory: "MultimediaApplication", operatingSystem: "Web, Windows",
  keywords: "AI video clipper, long video to shorts, auto captions, face tracking, video splitter, multi-platform publishing",
  description: HOME.description, publisher: { "@id": `${SITE}/#org` }, image: OG_IMAGE,
  offers: PLANS.map((p) => ({
    "@type": "Offer", name: p.name, price: p.price, priceCurrency: "USD", url: `${SITE}/pricing`,
    ...(p.price !== "0" ? { priceSpecification: { "@type": "UnitPriceSpecification", price: p.price, priceCurrency: "USD", unitText: "MONTH" } } : {}),
  })),
};
const faqLd = (faqs) => ({
  "@type": "FAQPage",
  mainEntity: faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
});
const crumbs = (items) => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map(([name, p], i) => ({ "@type": "ListItem", position: i + 1, name, item: url(p) })),
});
const graph = (...nodes) => ld({ "@context": "https://schema.org", "@graph": nodes });

// ------------------------------------------------------------------ <head>
function metaTags({ title, description, pathName, type = "website" }) {
  const u = url(pathName);
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`,
    `<link rel="canonical" href="${u}" />`,
    `<meta property="og:site_name" content="RinDrow" />`,
    `<meta property="og:type" content="${type}" />`,
    `<meta property="og:url" content="${u}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:image" content="${OG_IMAGE}" />`,
    `<meta property="og:image:alt" content="RinDrow turns one long video into many short clips" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(title)}" />`,
    `<meta name="twitter:description" content="${esc(description)}" />`,
    `<meta name="twitter:image" content="${OG_IMAGE}" />`,
  ].join("\n    ");
}

// Swap the app shell's page-specific tags for this page's.
function shellFor(shell, meta, ldHtml, bodyHtml) {
  let s = shell
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .replace(/\s*<meta (name|property)="(description|robots|og:[^"]+|twitter:[^"]+)"[^>]*>/g, "")
    .replace(/\s*<link rel="canonical"[^>]*>/g, "")
    .replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "");
  s = s.replace("</head>", `    ${metaTags(meta)}\n    ${ldHtml}\n  </head>`);
  return s.replace('<div id="root"></div>', `<div id="root">${bodyHtml}</div>`);
}

// ------------------------------------------------------------------ static page parts
const TOOLS = PAGES.map((p) => [p.nav, `/${p.slug}`]);
const NAV = `
<header class="sx-head"><div class="sx-wrap sx-row">
  <a href="/" class="sx-logo" aria-label="RinDrow home"><img src="/brand/logo-dark.png" alt="RinDrow" width="145" height="34" /></a>
  <nav class="sx-nav" aria-label="Main">
    <a href="/features">Features</a><a href="/pricing">Pricing</a>
    <a href="/#/login" class="sx-hide-sm">Log in</a>
    <a href="/#/signup" class="sx-btn sx-btn-sm">Start free</a>
  </nav>
</div></header>`;
const FOOT = `
<footer class="sx-foot"><div class="sx-wrap">
  <div class="sx-foot-grid">
    <div><img src="/brand/logo-dark.png" alt="RinDrow" width="137" height="32" />
      <p>One long video, a month of shorts. Clip, caption, add sound and post to YouTube, TikTok, Instagram and Facebook.</p></div>
    <div><p class="sx-foot-h">Tools</p>${TOOLS.slice(0, 6).map(([n, h]) => `<a href="${h}">${esc(n)}</a>`).join("")}</div>
    <div><p class="sx-foot-h">More</p>${TOOLS.slice(6).map(([n, h]) => `<a href="${h}">${esc(n)}</a>`).join("")}</div>
    <div><p class="sx-foot-h">Company</p><a href="/pricing">Pricing</a><a href="/features">All features</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div>
  </div>
  <p class="sx-copy">© ${new Date().getFullYear()} RinDrow. All rights reserved.</p>
</div></footer>`;

const faqHtml = (faqs) => `<div class="sx-faq">${faqs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("")}</div>`;
const ctaBand = (text = "Turn your next long video into a week of posts.") => `
<section class="sx-cta"><div class="sx-wrap sx-center">
  <h2>${esc(text)}</h2><p>Free plan, no card needed. 50 credits included.</p>
  <a class="sx-btn" href="/#/signup">Start free</a>
</div></section>`;

function staticPage({ meta, ldHtml, main }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0B0720" />
    ${metaTags(meta)}
    <link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png" />
    <link rel="icon" type="image/png" sizes="192x192" href="/brand/favicon-192.png" />
    <link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&family=Sora:wght@700;800&display=swap" rel="stylesheet" />
    <link rel="stylesheet" href="/seo/seo.css" />
    ${ldHtml}
  </head>
  <body>${NAV}
<main>${main}</main>${FOOT}
  </body>
</html>
`;
}

function toolPage(p) {
  const related = p.related.map((s) => PAGES.find((x) => x.slug === s)).filter(Boolean);
  const main = `
<section class="sx-hero"><div class="sx-wrap">
  <nav class="sx-crumbs" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/features">Features</a> / <span>${esc(p.nav)}</span></nav>
  <p class="sx-kicker">${esc(p.kicker)}</p>
  <h1>${esc(p.h1)}</h1>
  <p class="sx-lead">${esc(p.intro)}</p>
  <div class="sx-actions"><a class="sx-btn" href="/#/signup">Start free</a><a class="sx-btn sx-ghost" href="#how">How it works</a></div>
  <p class="sx-note">Free plan · 50 credits included · YouTube, TikTok, Instagram and Facebook</p>
</div></section>
<section id="how" class="sx-sec"><div class="sx-wrap">
  <h2>How it works</h2>
  <ol class="sx-steps">${p.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>
</div></section>
<section class="sx-sec sx-alt"><div class="sx-wrap">
  <h2>What you get</h2>
  <div class="sx-grid">${p.features.map(([h, t]) => `<article class="sx-card"><h3>${esc(h)}</h3><p>${esc(t)}</p></article>`).join("")}</div>
</div></section>
<section class="sx-sec"><div class="sx-wrap sx-narrow">
  <h2>Questions</h2>${faqHtml(p.faqs)}
</div></section>
<section class="sx-sec sx-alt"><div class="sx-wrap">
  <h2>Related</h2>
  <div class="sx-grid sx-grid-3">${related.map((r) => `<a class="sx-card sx-link" href="/${r.slug}"><h3>${esc(r.nav)}</h3><p>${esc(r.description)}</p></a>`).join("")}</div>
</div></section>${ctaBand()}`;
  const meta = { title: p.title, description: p.description, pathName: `/${p.slug}` };
  const ldHtml = graph(
    { "@type": "WebPage", "@id": `${url(`/${p.slug}`)}#page`, url: url(`/${p.slug}`), name: p.title, description: p.description, isPartOf: { "@id": `${SITE}/#site` }, about: { "@id": `${SITE}/#app` } },
    crumbs([["Home", "/"], ["Features", "/features"], [p.nav, `/${p.slug}`]]),
    faqLd(p.faqs),
  );
  return staticPage({ meta, ldHtml, main });
}

function featuresHub() {
  const main = `
<section class="sx-hero"><div class="sx-wrap">
  <p class="sx-kicker">Features</p>
  <h1>Everything RinDrow does</h1>
  <p class="sx-lead">From one long video to posted shorts: clipping, framing, captions, sound, branding and publishing, in one place.</p>
</div></section>
<section class="sx-sec"><div class="sx-wrap">
  <div class="sx-grid sx-grid-3">${PAGES.map((p) => `<a class="sx-card sx-link" href="/${p.slug}"><p class="sx-kicker">${esc(p.kicker)}</p><h3>${esc(p.nav)}</h3><p>${esc(p.description)}</p></a>`).join("")}</div>
</div></section>${ctaBand()}`;
  const meta = { title: "Features: Clipping, Captions, Sound, Posting | RinDrow", description: "Every RinDrow feature: AI clipping, speaker tracking, animated captions in 27 languages, smart sound effects, brand overlays and auto-posting.", pathName: "/features" };
  const ldHtml = graph(
    crumbs([["Home", "/"], ["Features", "/features"]]),
    { "@type": "ItemList", itemListElement: PAGES.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: url(`/${p.slug}`), name: p.nav })) },
  );
  return staticPage({ meta, ldHtml, main });
}

function pricingPage() {
  const p = PRICING_PAGE;
  const main = `
<section class="sx-hero"><div class="sx-wrap sx-center">
  <p class="sx-kicker">Pricing</p>
  <h1>${esc(p.h1)}</h1>
  <p class="sx-lead">${esc(p.intro)}</p>
</div></section>
<section class="sx-sec"><div class="sx-wrap">
  <div class="sx-grid sx-grid-3">${PLANS.map((pl) => `
    <article class="sx-card sx-plan${pl.id === "creator" ? " sx-featured" : ""}">
      <h3>${pl.name}</h3>
      <p class="sx-price">$${pl.price}<span>${pl.price === "0" ? " forever" : " / month"}</span></p>
      <p class="sx-muted">${pl.credits.toLocaleString("en-US")} web credits<br>${pl.desktopCredits.toLocaleString("en-US")} planned desktop processing credits (3×)</p>
      <ul>${pl.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
      <a class="sx-btn${pl.id === "creator" ? "" : " sx-ghost"}" href="/#/signup">${pl.id === "free" ? "Start free" : `Choose ${pl.name}`}</a>
    </article>`).join("")}</div>
</div></section>
<section class="sx-sec sx-alt"><div class="sx-wrap sx-narrow">
  <h2>Questions</h2>${faqHtml(p.faqs)}
</div></section>${ctaBand()}`;
  const meta = { title: p.title, description: p.description, pathName: "/pricing" };
  const ldHtml = graph(APP, crumbs([["Home", "/"], ["Pricing", "/pricing"]]), faqLd(p.faqs));
  return staticPage({ meta, ldHtml, main });
}

function notFound() {
  const main = `
<section class="sx-hero"><div class="sx-wrap sx-center">
  <p class="sx-kicker">404</p>
  <h1>This page didn't make the cut</h1>
  <p class="sx-lead">The link may be old or mistyped. Try one of these instead.</p>
  <div class="sx-actions sx-center-row"><a class="sx-btn" href="/">Go home</a><a class="sx-btn sx-ghost" href="/features">See features</a></div>
</div></section>`;
  return staticPage({ meta: { title: "Page not found | RinDrow", description: "This page doesn't exist.", pathName: "/404" }, ldHtml: "", main })
    .replace(/<meta name="robots"[^>]*>/, '<meta name="robots" content="noindex, follow" />');
}

// The home page's crawlable text (the app replaces it as soon as it loads).
function homeBody() {
  return `<main class="seo-pre">
<h1>${esc(HOME.h1)}</h1>
<p>${esc(HOME.intro)}</p>
<h2>What RinDrow does</h2>
<ul>${PAGES.map((p) => `<li><a href="/${p.slug}">${esc(p.nav)}</a>: ${esc(p.description)}</li>`).join("")}</ul>
<h2>Pricing</h2>
<ul>${PLANS.map((p) => `<li>${p.name}: $${p.price}${p.price === "0" ? "" : " a month"}, ${p.credits.toLocaleString("en-US")} web credits; planned desktop app ${p.desktopCredits.toLocaleString("en-US")} processing credits (3×)</li>`).join("")}</ul>
<p><a href="/pricing">See pricing</a> · <a href="/features">All features</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p>
<h2>Questions</h2>
${HOME.faqs.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join("")}
</main>`;
}

// ------------------------------------------------------------------ write everything
const shellPath = path.join(DIST, "index.html");
if (!fs.existsSync(shellPath)) throw new Error("Run vite build first (dist/index.html missing).");
const shell = fs.readFileSync(shellPath, "utf-8");
const write = (rel, content) => {
  const f = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
};

const SITE_NODE = { "@type": "WebSite", "@id": `${SITE}/#site`, url: `${SITE}/`, name: "RinDrow", publisher: { "@id": `${SITE}/#org` } };
write("index.html", shellFor(shell, { title: HOME.title, description: HOME.description, pathName: "/" },
  graph(ORG, SITE_NODE, APP, faqLd(HOME.faqs)), homeBody()));

for (const [slug, title, description] of [
  ["privacy", "Privacy Policy | RinDrow", "How RinDrow collects, uses and protects your data, videos and connected accounts."],
  ["terms", "Terms of Service | RinDrow", "The terms for using RinDrow, including content rights, plans, credits and publishing."],
  ["waitlist", "Join the RinDrow launch list", "Get Creator access and 1,000 launch credits when RinDrow launches. Join with your email."],
]) {
  write(`${slug}.html`, shellFor(shell, { title, description, pathName: `/${slug}` },
    graph(crumbs([["Home", "/"], [title.split(" |")[0], `/${slug}`]])),
    `<main class="seo-pre"><h1>${esc(title.split(" |")[0])}</h1><p>${esc(description)}</p></main>`));
}

for (const p of PAGES) write(`${p.slug}.html`, toolPage(p));
write("features.html", featuresHub());
write("pricing.html", pricingPage());
write("404.html", notFound());

const routes = ["/", "/features", "/pricing", ...PAGES.map((p) => `/${p.slug}`), "/privacy", "/terms", "/waitlist"];
write("seo-routes.json", JSON.stringify(routes));

write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${routes.map((r) => `  <url><loc>${url(r)}</loc><lastmod>${TODAY}</lastmod><changefreq>${r === "/" ? "weekly" : ["/privacy", "/terms"].includes(r) ? "yearly" : "monthly"}</changefreq><priority>${r === "/" ? "1.0" : ["/privacy", "/terms"].includes(r) ? "0.3" : r === "/pricing" || r === "/features" ? "0.9" : "0.8"}</priority></url>`).join("\n")}
</urlset>
`);

write("robots.txt", `User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${SITE}/sitemap.xml
`);

write("manifest.webmanifest", JSON.stringify({
  name: "RinDrow", short_name: "RinDrow", description: HOME.description,
  start_url: "/", display: "standalone", background_color: "#0B0720", theme_color: "#0B0720",
  icons: [{ src: "/brand/favicon-192.png", sizes: "192x192", type: "image/png" }, { src: "/brand/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
}, null, 2));

// For AI search assistants: a plain summary with links (llmstxt.org).
write("llms.txt", `# RinDrow

> ${HOME.description}

${HOME.intro}

## Plans
${PLANS.map((p) => `- ${p.name}: $${p.price}${p.price === "0" ? "" : "/month"}, ${p.credits} web credits; planned desktop allowance ${p.desktopCredits} (3×). One credit = one minute of source video.`).join("\n")}

## Features
${PAGES.map((p) => `- [${p.nav}](${url(`/${p.slug}`)}): ${p.description}`).join("\n")}

## More
- [Pricing](${url("/pricing")})
- [Privacy Policy](${url("/privacy")})
- [Terms of Service](${url("/terms")})
`);

console.log(`seo: ${routes.length} pages for ${SITE} (+ sitemap, robots, manifest, llms.txt, 404)`);
