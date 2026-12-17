import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Legal documents and the rules that depend on them.
 *
 * The text people agree to lives in backend/legal/<doc>.md (or LEGAL_DIR),
 * and the Terms and Privacy pages render those same files. Each file starts
 * with front matter:
 *
 *   ---
 *   title: Privacy Policy
 *   version: 2026-12-15
 *   status: draft | published
 *   updated: 15 December 2026
 *   ---
 *
 * A document is *published* only when every one of these holds:
 *   - the file exists,
 *   - its status is `published`,
 *   - it has no unfilled {{PLACEHOLDER}} left in it,
 *   - TERMS_VERSION / PRIVACY_VERSION is set and equals the file's version.
 *
 * New accounts can be created only while both documents are published, so a
 * version can't be switched on for text that doesn't exist, is still a
 * draft, or doesn't match what's served. Existing accounts sign in as normal.
 * `npm run legal:check` runs the same check before a deploy.
 */
export const MIN_AGE = 18;

export const DOCS = {
  terms: { title: 'Terms of Service', envKey: 'TERMS_VERSION' },
  privacy: { title: 'Privacy Policy', envKey: 'PRIVACY_VERSION' },
};

const DEFAULT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../legal');
const legalDir = () => process.env.LEGAL_DIR || DEFAULT_DIR;
// Read straight from the environment (same rules as config/env.js: blank
// means unset), so `npm run legal:check` runs without the server's secrets.
const configuredVersion = (key) => {
  const v = process.env[key];
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
};
const PLACEHOLDER = /\{\{\s*([A-Z0-9_]+)\s*\}\}/g;

/** Split front matter from the body. Tolerates CRLF. */
const parseFile = (raw) => {
  const text = raw.replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  const meta = {};
  if (m) {
    for (const line of m[1].split('\n')) {
      const i = line.indexOf(':');
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return { meta, body: m ? text.slice(m[0].length) : text };
};

/**
 * Body to sections: `## Heading {#id}` starts a section; blank lines separate
 * paragraphs. Paragraph text is returned as-is (the client renders
 * [text](/path) links and {{PLACEHOLDERS}}).
 */
const toSections = (body) => {
  const sections = [];
  let current = null;
  for (const block of body.split(/\n{2,}/)) {
    const chunk = block.trim();
    if (!chunk) continue;
    const h = /^##\s+(.+?)(?:\s*\{#([a-z0-9-]+)\})?$/.exec(chunk);
    if (h) {
      current = { id: h[2] || h[1].toLowerCase().replace(/[^a-z0-9]+/g, '-'), title: h[1], paragraphs: [] };
      sections.push(current);
    } else {
      if (!current) {
        current = { id: 'intro', title: '', paragraphs: [] };
        sections.push(current);
      }
      current.paragraphs.push(chunk.replace(/\n/g, ' '));
    }
  }
  return sections;
};

/** Read one document; null if the file doesn't exist. */
export const readLegalDocument = (doc) => {
  if (!DOCS[doc]) return null;
  let raw;
  try {
    raw = fs.readFileSync(path.join(legalDir(), `${doc}.md`), 'utf8');
  } catch {
    return null;
  }
  const { meta, body } = parseFile(raw);
  const placeholders = [...new Set([...body.matchAll(PLACEHOLDER)].map((x) => x[1]))];
  return {
    doc,
    title: meta.title || DOCS[doc].title,
    version: meta.version || null,
    status: meta.status === 'published' ? 'published' : 'draft',
    updated: meta.updated || null,
    placeholders,
    sections: toSections(body),
  };
};

/** Whether a document is published, and if not, exactly why not. */
export const documentStatus = (doc) => {
  const { title, envKey } = DOCS[doc];
  const configured = configuredVersion(envKey);
  const file = readLegalDocument(doc);
  const blockers = [];
  if (!file) blockers.push(`${title}: no document at legal/${doc}.md`);
  else {
    if (file.status !== 'published') blockers.push(`${title}: marked "${file.status}", not "published"`);
    if (file.placeholders.length) blockers.push(`${title}: unfilled ${file.placeholders.map((p) => `{{${p}}}`).join(', ')}`);
  }
  if (!configured) blockers.push(`${title}: ${envKey} is not set`);
  else if (file && file.version !== configured) {
    blockers.push(`${title}: ${envKey} (${configured}) does not match the document version (${file.version ?? 'none'})`);
  }
  return { version: configured, published: blockers.length === 0, blockers };
};

/** Public summary for the sign-up form. Blockers stay server-side. */
export const legalStatus = () => {
  const terms = documentStatus('terms');
  const privacy = documentStatus('privacy');
  return {
    minAge: MIN_AGE,
    terms: { version: terms.version, published: terms.published },
    privacy: { version: privacy.version, published: privacy.published },
    registrationOpen: terms.published && privacy.published,
  };
};

/** Everything standing between now and open sign-ups (for logs and the check script). */
export const publicationBlockers = () => [...documentStatus('terms').blockers, ...documentStatus('privacy').blockers];

/**
 * A version that is configured but doesn't match a publishable document is a
 * deployment mistake (as opposed to "not published yet", which is a choice).
 */
export const misconfiguredVersions = () =>
  Object.keys(DOCS).flatMap((doc) => {
    const s = documentStatus(doc);
    return s.version && !s.published ? s.blockers : [];
  });
