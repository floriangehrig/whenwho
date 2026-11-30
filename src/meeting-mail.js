// Extra parts of meeting invitation emails (docs/features/meetings.md): the meeting's open questions as a call to action.
// Pure text, no imports. The Home Screen / account card is in mail-pitch.js.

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
