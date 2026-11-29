# Constitution (non-negotiables)

Every change, every spec and every AI-generated plan must respect these rules. If a feature needs to break one, stop and ask first.

1. **Free plan only.** The site runs on the Cloudflare Workers Free plan and the Resend free tier, with no usage billing. Keep the subrequest and CPU limits in mind (for example `PUSH_MAX`, batched emails).
2. **No runtime dependencies, no build step.** The shipped app is the Worker plus static files. Dev-only tools (tests, linters) are fine.
3. **Privacy by design (GDPR).**
   - Every table holding personal data is in `USER_DATA` (export + delete).
   - Every new outside service or new kind of stored data is described in the privacy policy (`renderPrivacy`, bump `PRIVACY_UPDATED`).
   - Nothing loads from third parties on page load.
4. **German legal pages** (Impressum, privacy, DSA rules) stay linked on every page and in every email.
5. **Two languages.** Everything user-visible exists in English and German.
6. **Security.**
   - Strict CSP with no `'unsafe-inline'` and no inline handlers.
   - Validate every input in the Worker and escape every output in the page.
   - Secrets never go in the repo.
   - Rate-limit anything that can be abused.
7. **Safe deploys.** Pushing `main` deploys to production, and only the owner pushes. Migrations are additive and are applied to production before the code that needs them.
