// Extra parts of meeting invitation emails (docs/features/meetings.md): the meeting's open questions as a call to action,
// and a short pitch (Home Screen + free account, with steps) for people who don't have an account yet. Pure text, no imports.

const MAX_SHOWN = 5;

// The open questions for meeting mt: linked to it (link.to 'meetings'), or asked before each meeting (link.to 'after',
// when 'before', no ids = every meeting). qs = questionsOf(inst) (questionnaire links already applied).
export function meetingQuestions(qs, mt) {
  return (qs || []).filter((q) => {
    if (!q || q.closed || !q.link) return false;
    const ids = Array.isArray(q.link.ids) ? q.link.ids : [];
    if (q.link.to === 'meetings') return ids.includes(mt.id);
    if (q.link.to === 'after' && q.link.when === 'before') return !ids.length || ids.includes(mt.id);
    return false;
  });
}

// items = [{ label, req }] (labels already filled in per round). href = the poll's Meetings tab.
// Returns { text, label, body, button } or null without questions.
export function questionCta(lang, items, href) {
  if (!items || !items.length) return null;
  const de = lang === 'de';
  const shown = items.slice(0, MAX_SHOWN), more = items.length - shown.length;
  const label = de ? (items.length === 1 ? 'Eine Frage zum Termin' : `${items.length} Fragen zum Termin`)
    : (items.length === 1 ? 'A question about this meeting' : `${items.length} questions about this meeting`);
  const lines = shown.map((q) => `• ${String(q.label || '').replace(/:$/, '')}${q.req ? (de ? ' (Pflicht)' : ' (required)') : ''}`);
  if (more) lines.push(de ? `… und ${more} weitere` : `… and ${more} more`);
  const ask = de ? 'Bitte beantworte sie vor dem Termin, damit alles geplant werden kann:' : 'Please answer before the meeting, so everything can be planned:';
  const body = `${ask}\n${lines.join('\n')}`;
  const button = { href, label: de ? 'Fragen beantworten' : 'Answer the questions' };
  return { label, body, button, text: `❓ ${label}\n${body}\n${button.label}: ${href}` };
}

// For people without an account: why to keep when-who at hand, and how. site = the site's address.
export function appPitch(lang, site) {
  const de = lang === 'de', signup = `${site}/?account`;
  const label = de ? 'when-who immer dabei' : 'Keep when-who at hand';
  const body = de ? [
    'Leg when-who auf deinen Home-Bildschirm und erstell ein kostenloses Konto: Dann bekommst du eine Nachricht, wenn sich der Termin ändert oder jemand im Chat schreibt, siehst alle deine Termine in einem Kalender und beantwortest Fragen direkt aus deinem Posteingang. Kostenlos, ohne App Store.',
    '',
    '1. Öffne die Umfrage auf deinem Handy.',
    '   iPhone / iPad: in Safari auf Teilen ⬆️ → Zum Home-Bildschirm.',
    '   Android: in Chrome auf ⋮ → Zum Startbildschirm hinzufügen (oder App installieren).',
    '   Computer: das Installieren-Symbol in der Adressleiste (Chrome / Edge) oder Ablage → Zum Dock hinzufügen (Safari).',
    `2. Melde dich mit dieser E-Mail-Adresse an: ${signup}`,
    '   Wir schicken dir einen Code, kein Passwort nötig. Deine Antworten mit dieser Adresse landen in deinem Konto.',
    '3. Schalte Benachrichtigungen ein, wenn when-who fragt.',
  ] : [
    'Save when-who to your Home Screen and create a free account: you get a message when the meeting changes or someone writes in the chat, see all your meetings in one calendar, and answer questions right from your Inbox. Free, no app store.',
    '',
    '1. Open the poll on your phone.',
    '   iPhone / iPad: in Safari tap Share ⬆️ → Add to Home Screen.',
    '   Android: in Chrome tap ⋮ → Add to Home screen (or Install app).',
    '   Computer: the install icon in the address bar (Chrome / Edge) or File → Add to Dock (Safari).',
    `2. Sign up with this email address: ${signup}`,
    "   We email you a code, no password needed. Your answers with this address move into your account.",
    '3. Turn on notifications when when-who asks.',
  ];
  return { label, body: body.join('\n'), text: `📱 ${label}\n${body.join('\n')}` };
}
