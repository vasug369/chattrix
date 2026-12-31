# Legal documents

The Terms of Service (`terms.md`) and Privacy Policy (`privacy.md`) that the
app serves at `/terms` and `/privacy`, and that people agree to at sign-up.

## Publishing a document

1. Finish the text. Replace every `{{PLACEHOLDER}}` with real, verified
   details (for example the grievance officer's name and contact).
2. Set `status: published` and a new `version:` in the front matter, and
   update `updated:`.
3. Set the matching `TERMS_VERSION` / `PRIVACY_VERSION` in the API's
   environment to that exact version.
4. Run `npm run legal:check` (it fails if a configured version has no
   matching published document) and deploy.

New accounts open only while both documents pass. Changing a document means a
new version; sign-ups then record consent to the new one.

## Status today

- `privacy.md`: draft. Needs the owner's review of the retention and age
  sections, and the grievance officer's verified name and contact.
- `terms.md`: draft, approved by the owner. Publishes together with the
  Privacy Policy once the grievance officer's details are filled in.
