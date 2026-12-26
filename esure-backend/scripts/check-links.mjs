#!/usr/bin/env node
/**
 * Offline repository link checker (issue #330).
 *
 * Validates all relative links in the workspace Markdown documents plus the
 * repository root README:
 *   - Links outside the repository (`../…`) and external URLs are skipped;
 *     README links across workspaces already covered there.
 *   - Relative links that point at files keep their extension as-is: only
 *     `.md` links may omit the extension, and directory-like links resolve to
 *     the directory itself (or its README when present).
 *   - Same-file anchors (`#section`) and `.md` links carrying an anchor are
 *     validated against the referenced document's GitHub-style heading slugs.
 *
 * Exits nonzero when any link is broken.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const OFFLINE = process.argv.includes("--offline");
const WORKSPACE_ROOT = resolve(dirname(process.argv[1]), "..", "..");
const DOC_DIRECTORIES = [join(WORKSPACE_ROOT, "esure-docs")];
const README_FILES = [join(WORKSPACE_ROOT, "README.md")];

const linkPattern = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)|<((?:https?|mailto):[^>]+)>/g;

function listMarkdownFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listMarkdownFiles(path));
    else if (entry.isFile() && /\.md$/i.test(entry.name)) files.push(path);
  }
  return files;
}

function extractLinks(markdown) {
  const links = [];
  for (const match of markdown.matchAll(linkPattern)) {
    const target = match[1] ?? match[2];
    if (target) links.push(target);
  }
  return links;
}

/** GitHub-style heading slugs present in a Markdown document. */
function headingSlugs(markdown) {
  const slugs = new Set();
  for (const rawLine of markdown.split(/\r?\n/)) {
    const heading = /^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(rawLine);
    if (!heading) continue;
    const slug = heading[1]
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\-_ ]/gu, "")
      .trim()
      .replace(/\s+/g, "-");
    if (slug) slugs.add(slug);
  }
  return slugs;
}

function stripCodeFences(markdown) {
  return markdown.split(/\r?\n/).filter((line) => !line.trim().startsWith("```")).join("\n");
}

/**
 * Resolve and validate one relative link.
 * Returns an error string, or undefined when the link is valid.
 */
function validateLink({ link, file }) {
  if (/^(?:https?|mailto):/i.test(link)) return undefined; // external: skipped offline
  if (link.startsWith("/") || link.startsWith("../") || link === "..") return undefined; // outside root: skipped

  const [pathPart = "", anchor = ""] = link.split("#");
  const base = dirname(file);

  // Same-file anchor only.
  if (!pathPart) {
    const slugs = headingSlugs(stripCodeFences(readFileSync(file, "utf8")));
    return anchor && !slugs.has(anchor.toLowerCase()) ? `anchor #${anchor} is not a heading in ${file}` : undefined;
  }

  const decodedPath = decodeURIComponent(pathPart);
  const asFile = resolve(base, decodedPath);
  if (asFile.startsWith(WORKSPACE_ROOT) === false) return undefined; // escapes the repo: skipped

  if (/\.md$/i.test(decodedPath)) {
    if (!existsSync(asFile)) return `Target not found: ${asFile}`;
    if (anchor) {
      const slugs = headingSlugs(stripCodeFences(readFileSync(asFile, "utf8")));
      if (!slugs.has(anchor.toLowerCase())) return `Anchor #${anchor} missing in ${asFile}`;
    }
    return undefined;
  }

  // Directory-like link (with or without trailing slash).
  const asDirectory = /\/$/.test(decodedPath) ? resolve(base, decodedPath) : asFile;
  if (statSync(asFile, { throwIfNoEntry: false })?.isDirectory()) {
    return existsSync(asDirectory) ? undefined : `Target directory not found: ${asDirectory}`;
  }

  // Non-markdown asset: the link must name an existing file as written.
  return existsSync(asFile) ? undefined : `Target not found: ${asFile}`;
}

let errors = 0;
for (const directory of DOC_DIRECTORIES) {
  process.stdout.write(`Checking links in ${directory} (offline mode: ${OFFLINE})...\n`);
  for (const file of listMarkdownFiles(directory)) {
    for (const link of extractLinks(stripCodeFences(readFileSync(file, "utf8")))) {
      const error = validateLink({ link, file });
      if (error) {
        errors += 1;
        process.stdout.write(`✗ Broken link in ${file}\n  Link: ${link}\n  ${error}\n`);
      }
    }
  }
}
for (const file of README_FILES) {
  if (!existsSync(file)) continue;
  process.stdout.write(`Checking links in ${file} (offline mode: ${OFFLINE})...\n`);
  for (const link of extractLinks(stripCodeFences(readFileSync(file, "utf8")))) {
    const error = validateLink({ link, file });
    if (error) {
      errors += 1;
      process.stdout.write(`✗ Broken link in ${file}\n  Link: ${link}\n  ${error}\n`);
    }
  }
}
process.stdout.write(errors ? `Found ${errors} link validation error(s).\n` : "All repository links resolved.\n");
process.exitCode = errors ? 1 : 0;
