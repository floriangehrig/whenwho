---
name: two-options
description: Use when the user asks for a design, mockup, UI change, new feature or approach AND their prompt includes their own ideas for how it should look or work ("maybe…", "I was thinking…", "something like…", a sketch or a list of suggestions). Show Claude's own proposal next to one built on the user's ideas, compare them honestly, recommend one, then build only the chosen one.
---

# Two options: Claude's own idea and the user's idea

The user often has an idea in mind but doesn't know if it beats what Claude would come up with on its own. So whenever their prompt carries their own ideas for a design, feature or approach, show both.

## When this applies
- **Applies:** design and UI work (mockups, layouts, new screens, redesigns), new features, and choosing an approach, whenever the prompt contains the user's own ideas for the *how*.
- **Doesn't apply:**
  - plain instructions ("make the button red", "rename X");
  - bug fixes with an obvious fix;
  - prompts where the user says "exactly like this", "just do it" or "no alternatives";
  - prompts that carry no ideas of the user's own. Then just do your best version.

## How
1. **Separate requirements from ideas.**
   - Requirements are goals and constraints. Both options must meet them.
   - Ideas are the user's suggestions for the solution.
   - If something could be either, treat it as an idea and say so.
2. **Option A: your own proposal.** Design it from the requirements, `docs/design.md` and the existing UI, as if the ideas weren't there. Don't just tweak the user's idea; if you end up with the same thing, say so and skip to step 5.
3. **Option B: the user's ideas, done well.** Build the strongest version of their idea, not a strawman. Fix its obvious weak spots and keep its spirit.
4. **Compare.** Write a few lines or a small table: how each one serves the goal, phone use, consistency with the rest of the app, complexity / code size, risks. Then recommend one, or a mix, with the reason in one sentence. Be honest: if the user's idea is better, say so.
5. **Show it cheaply, then ask.**
   - For visual work, render both options side by side as a quick static mockup (scratch HTML harness or a screenshot of each). Don't implement both in the app.
   - Then ask which one to build. Build only the chosen one.

Keep it lean: two options, not five. The point is a fair comparison, not a catalogue.
