# Brainstorming

Ideas worth keeping, **not plans**. Nothing here is agreed, scheduled or promised: it is a parking place so good ideas
don't get lost between sessions. Read it only when the user asks for ideas or wants to pick the next feature.

- **Not a backlog:** a backlog holds work that is decided and waits its turn. An idea moves out of here only when the user
  picks it: then it gets a spec in `docs/features/<feature>.md` (feature-spec skill) and its entry here is deleted.
- **Adding:** when you suggest features to the user, add the ones worth keeping here (newest at the top of its section).
  Check for a similar entry first and extend that one instead of adding a duplicate.
- **Dropping:** don't delete a rejected idea; move it to *Dropped* with the reason, so it isn't suggested again.
- **Entry format:** `### Title`, then one line `Size · Status · added YYYY-MM-DD`, then *Idea*, *Why*, *Builds on*, *Watch out* (constitution, cost, privacy).
  Size: S (a day) · M (a week) · L (several weeks) · XL (changes what the app is). Status: raw · promising · user likes it.

## Big bets

### Organiser autopilot
L · promising · added 2026-12-08
- **Idea:** "Dinner with these 6 sometime in January, central, under €30" and the app runs it: creates the poll, chases
  non-answerers at good times, decides when it's clear, shortlists places, sends invites, reminds the day before, re-plans on
  a cancellation. The owner sees a short log and can step in any time.
- **Why:** removes the organiser's job instead of easing it; a story people tell their friends.
- **Builds on:** AI generate, nudge, hourly cron, deadlines, meetings, place search, Quick Suggest. Missing: a planner and the log.
- **Watch out:** ship in steps (auto-decide → auto-chase → re-plan); AI and email volume stay within free tiers.

### Calendar holds that write back
L · promising · added 2026-12-08
- **Idea:** answering yes puts tentative holds in your Google / Outlook calendar; once decided, the losing holds vanish and the
  winner becomes a real event that follows any change.
- **Why:** ends double-booking across polls; the main reason people trust paid schedulers.
- **Builds on:** OAuth calendars, token store, busy from other polls.
- **Watch out:** needs calendar write scope (Google verification), batch writes in cron for the subrequest limit, privacy policy update.

### A home for clubs (Vereine)
XL · raw · added 2026-12-08
- **Idea:** grow from "a poll" to "our club": season schedule, availability per event and team selection, attendance, roles
  (committee, coach, member), fee tracking without payments, announcements, documents.
- **Why:** ~600,000 Vereine in Germany run on WhatsApp and spreadsheets; a club comes back weekly for years. "GDPR-native, German, no ads" is a real selling point.
- **Builds on:** series, groups, roles, chat, Docs, to-dos, contact groups, clubs presets.
- **Watch out:** a strategic decision about what the app is. A paid tier would bend constitution rule 1 (ask first).

### Who's free tonight?
L · raw · added 2026-12-08
- **Idea:** friends opt in to share free / busy only; the app shows "4 friends free tonight", one tap proposes a plan, they get a push.
- **Why:** daily use instead of once per event; creates its own invitations.
- **Builds on:** friends, linked calendars, shared busy hours, Web Push.
- **Watch out:** privacy is the whole design: opt-in per friend, busy / free only, an easy "invisible" switch.

### Booking pages
L · raw · added 2026-12-08
- **Idea:** "book 30 minutes with me": office hours, round-robin across a team, buffers, daily maximum, booking form.
- **Why:** a second audience (freelancers, teachers, tutors, small practices) and a known way to earn money.
- **Builds on:** calendars and busy; best after *Calendar holds that write back*.
- **Watch out:** a different product feel from friends and groups; competes head-on with Calendly-style tools.

## Additions

### Split the costs
M · promising · added 2026-12-08
- **Idea:** per-poll list of who paid what, split among the people who came, fewest payments to settle ("Anna pays Ben €12"). Bookkeeping only, no money moves.
- **Why:** several Docs templates already ask for a hand-filled "Costs: what, paid by, amount" table.
- **Watch out:** new table → `USER_DATA`, privacy policy.

### Player limit and waiting list
M · promising · added 2026-12-08
- **Idea:** "max 10"; later yeses wait in line and the first one moves up (push / email) when someone drops out.
- **Builds on:** clubs presets, hourly cron, notifications.

### Decide automatically, with a minimum
M · promising · added 2026-12-08
- **Idea:** at the deadline or once N said yes, pick the best time and notify; "needs at least 4, else call it off".
- **Builds on:** deadlines, cron, meetings. First step of *Organiser autopilot*.

### Taking turns in a series
M · raw · added 2026-12-08
- **Idea:** rotate host / snacks / booking fairly across a series, skipping people who said no that week.
- **Builds on:** to-do lists, poll series.

### Who actually came
S · raw · added 2026-12-08
- **Idea:** the owner ticks attendance after a meeting; feeds the cost split and turn rotation; "came 9 of the last 10" visible to the owner only.

### Answer by replying to the email
M · promising · added 2026-12-08
- **Idea:** reply "yes", "no" or "Tue Thu" to an invite and it's recorded.
- **Why:** biggest help for older or reluctant guests.
- **Watch out:** Cloudflare Email Routing → Worker (free); parse carefully, verify the sender; privacy policy.

### Your usual week / copy last time
S · raw · added 2026-12-08
- **Idea:** learn patterns from past answers ("always busy Monday evenings") for a one-tap "fill like usual"; in a series, "same as last week".

### Shared photo album
M · raw · added 2026-12-08
- **Idea:** per-meeting photo strip using the R2 uploads already built (off) in Docs, with a size cap.
- **Watch out:** R2 free storage, content rules (DSA), `USER_DATA`.

### Lift sharing
S · raw · added 2026-12-08
- **Idea:** "I drive, 3 seats" / "I need a lift", matched per meeting; a to-do type. The playdate preset already mentions carpooling.

### Weather on outdoor meeting days
S · raw · added 2026-12-08
- **Idea:** forecast next to options and meetings, fetched by the Worker (never on page load).
- **Watch out:** new outside service → privacy policy, `PRIVACY_UPDATED`.

### Post updates to Telegram / Discord groups
M · raw · added 2026-12-08
- **Idea:** a bot or webhook that posts new polls, decisions and reminders into a group's chat app.

## Small and fun

### Secret Santa draw
S · promising · added 2026-12-08
- **Idea:** members join, names are drawn, each sees only their own person; blocked pairs (couples), wish-list field.
- **Why:** seasonal, shareable; pairs with gift to-do lists.

### Group year in review
S · raw · added 2026-12-08
- **Idea:** late December "your group's 2026": meetups, favourite day, never missed one, top reaction. All data exists.

### Countdown to the next meetup
S · raw · added 2026-12-08
- **Idea:** "Holiday in 12 days" on home and the invite.

### Quick feedback after a meetup
S · raw · added 2026-12-08
- **Idea:** one tap the next morning ("👍 again?") to continue a series or pick next time's place; mostly an after-meeting question preset.

### Packing list from a template
S · raw · added 2026-12-08
- **Idea:** trip checklist where each item is "everyone brings" or "one person brings"; a to-do variant.

### Pick someone at random
S · raw · added 2026-12-08
- **Idea:** spinner among the yeses ("who books the table?"), result posted to chat.

### Anonymous answers for questions
S · raw · added 2026-12-08
- **Idea:** answers shown without names, for "rate the evening" or touchy topics.

## Dropped

### Meet in the middle (travel times)
added 2026-12-08 · **Dropped:** needs a paid routing service; breaks the free-plan rule.
