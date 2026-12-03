import dotenv from "dotenv";
dotenv.config({ override: true });
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { siteConfig } from "../scripts/site-config.mjs";

const root = process.cwd();
const sitemapPath = path.join(root, "sitemap.xml");

function findHtmlFiles(directory, files = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "scripts" || entry.name === "tests") {
      continue;
    }
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      findHtmlFiles(fullPath, files);
    } else if (entry.isFile() && entry.name.endsWith(".html")) {
      files.push(fullPath);
    }
  }
  return files;
}

const htmlFiles = findHtmlFiles(root);

test("Build: Sitemap XML Validation", async (t) => {
  await t.test("sitemap.xml exists and has valid XML declaration and root tag", () => {
    assert.ok(fs.existsSync(sitemapPath), "sitemap.xml must exist");
    const xml = fs.readFileSync(sitemapPath, "utf8");
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), "XML declaration missing");
    assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), "Root urlset tag missing");
    assert.ok(xml.includes("</urlset>"), "Closing urlset tag missing");
  });

  await t.test("sitemap.xml entries have valid loc, lastmod (YYYY-MM-DD), changefreq, and priority", () => {
    const xml = fs.readFileSync(sitemapPath, "utf8");
    const urlBlocks = xml.match(/<url>[\s\S]*?<\/url>/g) || [];
    assert.ok(urlBlocks.length > 0, "sitemap.xml should contain url blocks");

    for (const block of urlBlocks) {
      const locMatch = block.match(/<loc>(.*?)<\/loc>/);
      const lastmodMatch = block.match(/<lastmod>(.*?)<\/lastmod>/);
      const changefreqMatch = block.match(/<changefreq>(.*?)<\/changefreq>/);
      const priorityMatch = block.match(/<priority>(.*?)<\/priority>/);

      assert.ok(locMatch, "Each url block must contain <loc>");
      assert.ok(lastmodMatch, "Each url block must contain <lastmod>");
      assert.ok(changefreqMatch, "Each url block must contain <changefreq>");
      assert.ok(priorityMatch, "Each url block must contain <priority>");

      assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(lastmodMatch[1].trim()), `Invalid lastmod format: ${lastmodMatch[1]}`);
      assert.ok(["always", "hourly", "daily", "weekly", "monthly", "yearly", "never"].includes(changefreqMatch[1].trim()));
      const prio = parseFloat(priorityMatch[1].trim());
      assert.ok(!isNaN(prio) && prio >= 0 && prio <= 1.0, `Invalid priority: ${priorityMatch[1]}`);
    }
  });

  await t.test("No duplicate sitemap URLs", () => {
    const xml = fs.readFileSync(sitemapPath, "utf8");
    const locMatches = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].trim());
    const seen = new Set();
    const duplicates = [];

    for (const loc of locMatches) {
      if (seen.has(loc)) {
        duplicates.push(loc);
      }
      seen.add(loc);
    }

    assert.equal(duplicates.length, 0, `Duplicate URLs found in sitemap: ${duplicates.join(", ")}`);
  });
});

test("Build: JSON-LD Parsing", async (t) => {
  await t.test("All JSON-LD blocks in HTML files are valid parseable JSON", () => {
    for (const file of htmlFiles) {
      const relPath = path.relative(root, file);
      const html = fs.readFileSync(file, "utf8");
      const ldJsonRegex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
      let match;
      let count = 0;

      while ((match = ldJsonRegex.exec(html)) !== null) {
        count++;
        const content = match[1].trim();
        assert.ok(content.length > 0, `Empty JSON-LD script found in ${relPath}`);
        try {
          const parsed = JSON.parse(content);
          assert.ok(parsed["@context"], `Missing @context in ${relPath}`);
          assert.ok(parsed["@type"] || parsed["@graph"], `Missing @type in ${relPath}`);
        } catch (err) {
          assert.fail(`Invalid JSON-LD syntax in ${relPath}: ${err.message}`);
        }
      }

      // Indexable pages must have at least 1 JSON-LD block (except 404)
      if (relPath !== "404.html") {
        assert.ok(count > 0, `Expected at least one JSON-LD block in ${relPath}`);
      }
    }
  });
});

test("Build: Canonical URL Validation", async (t) => {
  await t.test("All indexable HTML pages have valid, absolute canonical URLs", () => {
    for (const file of htmlFiles) {
      const relPath = path.relative(root, file);
      if (relPath === "404.html" || relPath === "thank-you.html") continue;

      const html = fs.readFileSync(file, "utf8");
      const canonicalMatch = html.match(/<link\s+[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["']/i);
      assert.ok(canonicalMatch, `Missing canonical link tag in ${relPath}`);

      const canonicalUrl = canonicalMatch[1];
      assert.ok(canonicalUrl.startsWith("https://mowarsondeveloper.netlify.app/"), `Canonical URL must be absolute and use production domain in ${relPath}`);
      assert.ok(!canonicalUrl.includes("//blog//"), `Canonical URL has duplicate slashes in ${relPath}`);
    }
  });
});

test("Build: Title & Description Validation", async (t) => {
  await t.test("Every HTML page contains exactly 1 title tag", () => {
    for (const file of htmlFiles) {
      const relPath = path.relative(root, file);
      const html = fs.readFileSync(file, "utf8");
      const titleMatches = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/gi) || [];
      assert.equal(titleMatches.length, 1, `Page ${relPath} must have exactly 1 title tag, found ${titleMatches.length}`);

      const titleText = titleMatches[0].replace(/<[^>]+>/g, "").trim();
      assert.ok(titleText.length >= 10, `Title in ${relPath} is too short (${titleText.length} chars)`);
    }
  });

  await t.test("Every indexable HTML page contains exactly 1 meta description", () => {
    for (const file of htmlFiles) {
      const relPath = path.relative(root, file);
      if (relPath === "404.html" || relPath === "thank-you.html") continue;

      const html = fs.readFileSync(file, "utf8");
      const descMatches = html.match(/<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/gi) || [];
      assert.equal(descMatches.length, 1, `Page ${relPath} must have exactly 1 meta description, found ${descMatches.length}`);

      const content = descMatches[0].match(/content=["']([^"']*)["']/i)[1].trim();
      assert.ok(content.length >= 30, `Meta description in ${relPath} is too short (${content.length} chars)`);
    }
  });
});

test("Build: Analytics & Integrations Preservation", async (t) => {
  const analyticsScript = fs.readFileSync(path.join(root, "script.js"), "utf8");

  await t.test("Analytics integrations are configured in the consent-aware loader", () => {
    assert.ok(analyticsScript.includes(siteConfig.integrations.ga4Id), "GA4 ID must be in script.js");
    assert.ok(analyticsScript.includes(siteConfig.integrations.gtmId), "GTM ID must be in script.js");
    assert.ok(analyticsScript.includes(siteConfig.integrations.metaPixelId), "Meta Pixel ID must be in script.js");
    assert.ok(analyticsScript.includes("'/posthog-init.js'"), "PostHog must load from the consent-aware loader");
  });

  await t.test("Pages defer site JavaScript and do not load analytics vendors statically", () => {
    for (const file of htmlFiles) {
      const relPath = path.relative(root, file);
      const html = fs.readFileSync(file, "utf8");

      if (relPath !== "404.html") {
        assert.match(html, /<script\b(?=[^>]*src=["'][^"']*script\.js["'])[^>]*\bdefer\b/i, `Site JavaScript must be deferred in ${relPath}`);
      }
      assert.ok(!html.includes("googletagmanager.com/gtag/js"), `GA4 must not load before consent in ${relPath}`);
      assert.ok(!html.includes("googletagmanager.com/gtm.js"), `GTM must not load before consent in ${relPath}`);
      assert.ok(!html.includes("/posthog-init.js"), `PostHog must not load before consent in ${relPath}`);
      if (relPath !== "thank-you.html") {
        assert.ok(!html.includes("connect.facebook.net/en_US/fbevents.js"), `Meta Pixel must not load before consent in ${relPath}`);
      }
    }
  });

  await t.test("Analytics vendors load only after explicit consent", () => {
    assert.match(analyticsScript, /if \(getConsent\(\) !== 'granted' \|\| window\.analyticsVendorsLoaded\) return;/);
    assert.match(analyticsScript, /function scheduleAnalyticsVendors\(\)/);
    assert.match(analyticsScript, /loadNewsletterFormWhenVisible/);
    assert.match(analyticsScript, /new IntersectionObserver/);
    assert.ok(!fs.readFileSync(path.join(root, "index.html"), "utf8").includes("f.convertkit.com/ckjs/ck.5.js"), "Newsletter script must not load before its form is visible");
    const posthogScript = fs.readFileSync(path.join(root, "posthog-init.js"), "utf8");
    assert.match(posthogScript, /localStorage\.getItem\("mowarson_analytics_consent"\) !== "granted"/);
  });
});

test("Build: Render-blocking font and link accessibility regressions", async (t) => {
  await t.test("Google Fonts stylesheets do not block rendering", () => {
    for (const file of htmlFiles) {
      const relPath = path.relative(root, file);
      const html = fs.readFileSync(file, "utf8");
      const activeMarkup = html.replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "");
      const fontLinks = activeMarkup.match(/<link\b(?=[^>]*href=["']https:\/\/fonts\.googleapis\.com\/css2?[^"']*["'])[^>]*>/gi) || [];

      for (const link of fontLinks) {
        assert.match(link, /media=["']print["']/i, `Google Fonts link must be non-blocking in ${relPath}`);
        assert.match(link, /onload=/i, `Google Fonts link must switch media after load in ${relPath}`);
      }
    }
  });

  await t.test("Homepage blog links have descriptive names", () => {
    const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
    assert.ok(indexHtml.includes("Read: SEO-friendly website design tips"), "SEO article link should name its destination");
    assert.ok(indexHtml.includes("Read: lead generation strategies"), "Lead generation article link should name its destination");
    assert.ok(indexHtml.includes("Read: choosing a web design consultant"), "Consultant article link should name its destination");

    const insightsStart = indexHtml.indexOf('id="insights-content"');
    const newsletterStart = indexHtml.indexOf("<!-- 100% FREE NEWSLETTER SECTION", insightsStart);
    assert.ok(insightsStart >= 0 && newsletterStart > insightsStart, "Homepage article drawer should be present");
    const articleDrawer = indexHtml.slice(insightsStart, newsletterStart);
    const readLinks = [...articleDrawer.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)]
      .filter(([, attributes]) => attributes.includes('class="btn-small"'));

    assert.equal(readLinks.length, 3, "Each homepage article card should have one read link");
    for (const [, attributes, text] of readLinks) {
      assert.match(text, /^Read More/);
      assert.match(text, /<span class="visually-hidden"\s*>:[^<]+<\/span\s*>/);
      assert.match(attributes, /aria-label="Read: [^"]+"/);
    }
  });

  await t.test("Blog listing cards use concise visible links with descriptive names", () => {
    const blogHtml = fs.readFileSync(path.join(root, "blog.html"), "utf8");
    const readLinks = [...blogHtml.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)]
      .filter(([, attributes]) => attributes.includes('class="btn-small"'));

    assert.equal(readLinks.length, 3, "Each blog card should have one read link");
    for (const [, attributes, text] of readLinks) {
      assert.match(text, /^Read More/);
      assert.match(text, /<span class="visually-hidden"\s*>:[^<]+<\/span\s*>/);
      assert.match(attributes, /aria-label="Read: [^"]+"/);
    }
  });
});
