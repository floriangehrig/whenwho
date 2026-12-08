-- Poll tabs the organiser switched off (docs/features/accounts-and-roles.md → Tabs): comma list of
-- meetings, questions, costs, docs. NULL = all on. What is in a switched-off tab is kept.
ALTER TABLE polls ADD COLUMN tabs_off TEXT;
