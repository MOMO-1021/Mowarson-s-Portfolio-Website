import fs from "node:fs";
import path from "node:path";

/**
 * Finds public/site HTML files scoped strictly to root `*.html` and `blog/*.html`
 * so SEO generation, validation, and tests never scan temporary or tool folders.
 */
export function findSiteHtmlFiles(rootDir) {
  const files = [];

  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".html")) {
      files.push(path.join(rootDir, entry.name));
    }
  }

  const blogDir = path.join(rootDir, "blog");
  if (fs.existsSync(blogDir)) {
    for (const entry of fs.readdirSync(blogDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith(".html")) {
        files.push(path.join(blogDir, entry.name));
      }
    }
  }

  return files.sort();
}
