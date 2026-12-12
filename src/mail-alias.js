// Mail domains that are the same mailbox under another name: one person, so one account (docs/features/people-and-contacts.md).
// Only providers where name@alias and name@main always belong to the same person AND mail to the main domain always arrives:
// whoever can read one can sign in to the other. So no outlook / hotmail / live, gmx.de / gmx.net or yahoo.* (different
// people), and no proton.me / protonmail.com (same person, but one of the two may not be switched on, so mail could bounce).
const MAIN = { 'googlemail.com': 'gmail.com', 'me.com': 'icloud.com', 'mac.com': 'icloud.com' };
const ALIASES = Object.keys(MAIN);

/** The address under its main domain: ana@googlemail.com -> ana@gmail.com. Others come back unchanged. */
export const mainAddress = (mail) => {
  const at = mail.lastIndexOf('@'), main = at > 0 && MAIN[mail.slice(at + 1).toLowerCase()];
  return main ? mail.slice(0, at + 1) + main : mail;
};

const toMain = (col) => `CASE ${ALIASES.map((d) => `WHEN ${col} LIKE '%@${d}' THEN LOWER(SUBSTR(${col}, 1, LENGTH(${col}) - ${d.length})) || '${MAIN[d]}'`).join(' ')} ELSE ${col} END`;

/**
 * Moves addresses stored before aliases were known to their main domain: of one mailbox (`addr`, already a main address) or
 * of everybody (daily cron). Where two accounts already exist for a mailbox, both stay as they are: nothing is lost.
 */
export async function foldAliases(env, addr = '') {
  const at = addr.lastIndexOf('@');
  const mine = ALIASES.filter((d) => MAIN[d] === addr.slice(at + 1)).map((d) => addr.slice(0, at + 1) + d);
  if (addr && !mine.length) return;
  const is = (col) => (addr ? `LOWER(${col}) IN (SELECT value FROM json_each(?1))` : `(${ALIASES.map((d) => `${col} LIKE '%@${d}'`).join(' OR ')})`);
  const run = (sql) => (addr ? env.DB.prepare(sql).bind(JSON.stringify(mine)) : env.DB.prepare(sql));
  const stmts = [
    run(`UPDATE OR IGNORE users SET email = ${toMain('email')} WHERE ${is('email')}`),
    run(`UPDATE participants SET email = ${toMain('email')} WHERE ${is('email')}
      AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = participants.user_id AND u.email = LOWER(participants.email))`),
    run(`UPDATE responses SET email = ${toMain('email')} WHERE ${is('email')}`),
    run(`UPDATE OR IGNORE friends SET to_email = ${toMain('to_email')} WHERE ${is('to_email')}`),
  ];
  if (!addr) {
    const members = ALIASES.reduce((s, d) => `REPLACE(${s}, '@${d}"', '@${MAIN[d]}"')`, 'members');
    stmts.push(run(`UPDATE OR IGNORE favourites SET email = ${toMain('email')} WHERE ${is('email')}`),
      run(`UPDATE contact_groups SET members = ${members} WHERE ${ALIASES.map((d) => `members LIKE '%@${d}"%'`).join(' OR ')}`));
  }
  await env.DB.batch(stmts);
}
