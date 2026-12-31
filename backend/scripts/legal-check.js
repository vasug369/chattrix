/**
 * Deployment check for the legal documents behind sign-up consent.
 *
 *   npm run legal:check
 *
 * Exits 1 if TERMS_VERSION or PRIVACY_VERSION is set but doesn't match a
 * published document in legal/ (missing, draft, unfilled placeholder, or a
 * different version). Unset versions are fine: sign-ups simply stay closed,
 * and the remaining publication steps are listed.
 */
import { misconfiguredVersions, publicationBlockers } from '../src/config/legal.js';

const misconfigured = misconfiguredVersions();
if (misconfigured.length) {
  console.error(`legal:check FAILED. A version is configured for text that isn't published:\n  - ${misconfigured.join('\n  - ')}`);
  process.exit(1);
}
const blockers = publicationBlockers();
console.log(
  blockers.length
    ? `legal:check ok. Sign-ups stay closed until these are done:\n  - ${blockers.join('\n  - ')}`
    : 'legal:check ok. Terms and Privacy are published; sign-ups are open.'
);
