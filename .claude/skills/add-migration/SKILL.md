---
name: add-migration
description: Add a D1 schema change to when-who the safe way. Covers the migration file, USER_DATA export / delete, the privacy policy, tests, the local apply, and the production apply order. Use whenever a change needs a new table or column, or the user mentions a migration or schema change.
---

# Add a migration (when-who)

The rules behind this are in CLAUDE.md → Rules → **Schema changes** and **Personal data stays covered**. Follow these steps in order.

1. **Create the file:**
   ```bash
   npx wrangler d1 migrations create whenwho <short_name>
   ```
   This makes `migrations/NNNN_<short_name>.sql`. Never edit or delete a migration that is already applied: it may be on production.
2. **Write backwards-compatible SQL.** The old code keeps running until the new code ships:
   - add columns with a `DEFAULT`;
   - new tables use `CREATE TABLE IF NOT EXISTS`;
   - add indexes for the lookups the code will do;
   - no renames or drops in the same release.
3. **Cover personal data** in `src/worker.js` → `USER_DATA`:
   - **New table:** add an entry with `rows` (export SQL) and `del` (delete SQL), using the `MINE` / `OWNED` sub-selects like the entries around it. If it holds nothing about a person, add `skip: '<reason>'`. Entries are in deletion order (children before parents).
   - **New column** on an existing table: check that the table's `rows` / `del` still cover it. `SELECT *` usually does; strip secrets (`*_hash`, tokens) the way the others are stripped.
   - Then set `USER_DATA_REVIEWED` to the new migration number.
4. **Privacy policy:** if this stores a **new kind** of personal data, or sends data somewhere new, describe it in `renderPrivacy()` (`public/index.html`), in English and German (`germanText()`), and bump `PRIVACY_UPDATED` to today.
5. **Docs:** update the feature doc that owns the table (`docs/features/<feature>.md`, *Data* section) with the migration number and the columns.
6. **Tests:** in `test/`, add or extend a Worker test that:
   - writes the new data through the API;
   - for personal data, checks that it is in `GET /api/me/export` and gone after the account-deletion flow (see `test/data-rights.test.js`).

   The tests apply all migrations automatically.
7. **Verify locally:**
   - `npm run check` (this fails until steps 3–4 are done);
   - `npm test`;
   - `npm run db:migrate:local`, then a quick manual check if the page changed.
8. **Production order:** tell the user to apply the migration **before** pushing the code that needs it:
   ```bash
   npm run db:migrate:remote
   ```
   It changes the production database, so never run it yourself without the user's explicit OK in this conversation. Then they push.
