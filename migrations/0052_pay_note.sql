-- Costs tab (docs/features/costs.md → Asking people to pay): how this person wants to be paid in this poll,
-- e.g. a PayPal.me link or bank details. Set by the person themself; shown on Settle up, in the shared text and in reminders.
ALTER TABLE participants ADD COLUMN pay_note TEXT;
