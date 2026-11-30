// The "Get more out of when-who" card in emails about a poll: Home Screen + free account for people without one, Home Screen +
// notifications for accounts that haven't turned them on anywhere. sendMail (worker.js) picks the audience per recipient and puts the
// card under the main button. Fixed texts only (nothing from users), no imports. docs/features/notifications.md

const FONT12 = 'font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.4px;color:#5B6578';
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Where mailBlocks leaves room for the card ({ pitchSlot: true }); sendMail replaces it, with '' for people who get none.
export const PITCH_SLOT = '<!--pitch-->';

const DE = {
  title: 'Mehr aus when-who herausholen',
  home: { icon: '📱', head: 'Auf den Home-Bildschirm legen', line: 'Öffnet sich wie eine App, ganz ohne App Store.', btn: 'So geht’s',
    perks: ['Öffnet sich wie eine App, ganz ohne App Store', 'Deine Umfragen und Termine mit einem Tipp'],
    steps: [['iPhone / iPad', 'in Safari Teilen → Zum Home-Bildschirm'], ['Android', 'in Chrome ⋮ → Zum Startbildschirm hinzufügen'],
      ['Computer', 'Installieren-Symbol in der Adressleiste (Chrome, Edge) oder Ablage → Zum Dock hinzufügen (Safari)']] },
  account: { icon: '👤', head: 'Kostenloses Konto erstellen', line: 'Deine Umfragen und Termine auf jedem Gerät. Kostenlos, ohne Passwort.', btn: 'Konto erstellen',
    perks: ['Benachrichtigungen, wenn sich ein Termin ändert (einmal einschalten)', 'Umfragen, Antworten und Termine auf jedem Gerät', 'Chat mit der Gruppe'],
    steps: [['1', 'Gib diese E-Mail-Adresse ein'], ['2', 'Tipp den 6-stelligen Code ein, den wir dir schicken (kein Passwort)'],
      ['3', 'Fertig: Antworten mit dieser Adresse landen in deinem Konto']] },
  push: { icon: '🔔', head: 'Benachrichtigungen einschalten', line: 'Eine Nachricht, wenn sich ein Termin ändert oder jemand schreibt.', btn: 'Einschalten',
    perks: ['Eine Nachricht, wenn sich ein Termin ändert', 'Neue Chat-Nachrichten und Fragen sofort sehen'],
    steps: [['1', 'iPhone / iPad: erst auf den Home-Bildschirm legen und dort öffnen'], ['2', 'Anmelden und Benachrichtigungen erlauben']] },
};
const EN = {
  title: 'Get more out of when-who',
  home: { icon: '📱', head: 'Save it to your Home Screen', line: 'Opens like an app, no app store needed.', btn: 'Show me how',
    perks: ['Opens like an app, no app store needed', 'Your polls and meetings one tap away'],
    steps: [['iPhone / iPad', 'in Safari, Share → Add to Home Screen'], ['Android', 'in Chrome, ⋮ → Add to Home screen'],
      ['Computer', 'install icon in the address bar (Chrome, Edge) or File → Add to Dock (Safari)']] },
  account: { icon: '👤', head: 'Create your free account', line: 'Your polls and meetings on every device. Free, no password.', btn: 'Create free account',
    perks: ['Notifications when a meeting changes (turn them on once)', 'Polls, answers and meetings on every device', 'Chat with the group'],
    steps: [['1', 'Enter this email address'], ['2', 'Type the 6-digit code we email you (no password)'],
      ['3', 'Done: answers with this address move into your account']] },
  push: { icon: '🔔', head: 'Turn on notifications', line: 'A message when a meeting changes or someone writes.', btn: 'Turn on',
    perks: ['A message when a meeting changes', 'See new chat messages and questions right away'],
    steps: [['1', 'iPhone / iPad: add it to your Home Screen first and open it there'], ['2', 'Sign in and allow notifications']] },
};

// Outlined, so it doesn't compete with the email's main (solid) button.
const button = (href, label) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:10px 0 0"><tr><td style="border:1px solid #1F5EFF;border-radius:8px;background:#ffffff">
      <a href="${esc(href)}" style="display:inline-block;padding:8px 16px;font-size:14px;font-weight:600;color:#1F5EFF;text-decoration:none;border-radius:8px">${esc(label)}</a></td></tr></table>`;
const row = (mark, html, color = '#5B6578') => `<tr><td style="padding:1px 8px 1px 0;color:${color};vertical-align:top;white-space:nowrap">${mark}</td><td style="padding:1px 0;color:#334155">${html}</td></tr>`;
const table = (rows) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 0;font-size:14px;line-height:1.5">${rows}</table>`;

// audience 'guest' (no account) | 'account' (has one, no device with notifications) | anything else: null.
// size 'full' (perks + how-to steps) | 'compact' (one line each). Returns { html, text } or null.
export function appPitch(lang, site, audience, size = 'full') {
  if (!site || !['guest', 'account'].includes(audience)) return null;
  const L = lang === 'de' ? DE : EN, full = size === 'full';
  const parts = [[L.home, `${site}/?guide=home`], audience === 'guest' ? [L.account, `${site}/?account&signup`] : [L.push, `${site}/?guide=push`]];
  const html = `<div style="margin:0 0 20px;padding:14px 16px 16px;border:1px solid #E2E8F0;border-radius:10px;background:#F5F7FB">
    <div style="${FONT12}">${esc(L.title)}</div>${parts.map(([p, href], i) => `
    <div style="margin:${i ? 14 : 8}px 0 0;${i ? 'padding:14px 0 0;border-top:1px solid #E2E8F0' : ''}">
      <div style="font-size:15px;font-weight:700;color:#0B1F3A"><span style="padding-right:6px">${p.icon}</span>${esc(p.head)}</div>
      ${full ? table(p.perks.map((x) => row('✓', esc(x), '#1F5EFF')).join('')) + table(p.steps.map(([k, x]) => (/^\d$/.test(k) ? row(k + '.', esc(x)) : `<tr><td style="padding:1px 0;color:#334155"><b>${esc(k)}:</b> ${esc(x)}</td></tr>`)).join(''))
        : `<div style="font-size:14px;line-height:1.5;color:#334155">${esc(p.line)}</div>`}
      ${button(href, p.btn)}</div>`).join('')}</div>`;
  const text = [L.title, ...parts.flatMap(([p, href]) => ['', `${p.icon} ${p.head}`,
    ...(full ? [...p.perks.map((x) => `✓ ${x}`), ...p.steps.map(([k, x]) => (/^\d$/.test(k) ? `${k}. ${x}` : `${k}: ${x}`))] : [p.line]), `${p.btn}: ${href}`])].join('\n');
  return { html, text };
}

// A plain-text email with the card's text above its footer ("\n\n—\n…"), or at the end without one.
export function withPitchText(text, pitch) {
  if (!pitch) return text;
  const i = text.lastIndexOf('\n\n—\n');
  return i < 0 ? `${text}\n\n${pitch.text}` : `${text.slice(0, i)}\n\n${pitch.text}${text.slice(i)}`;
}
