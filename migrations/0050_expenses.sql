-- Costs tab (docs/features/costs.md): what people paid for the group and how it is split, plus recorded settle-up payments.
-- Only keeps track of who owes whom: no money moves through when-who.
CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  poll_id TEXT NOT NULL,
  instance_id TEXT,                       -- the round it belongs to (series); NULL = the whole poll
  kind TEXT NOT NULL DEFAULT 'cost',      -- 'cost' | 'pay' (a settle-up payment from paid_by to the one person in split)
  title TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL,                -- in the currency's minor unit (cents)
  currency TEXT NOT NULL DEFAULT 'EUR',
  paid_by TEXT NOT NULL,                  -- participant id
  mode TEXT NOT NULL DEFAULT 'equal',     -- equal | shares | exact
  split TEXT NOT NULL,                    -- JSON [{ "p": participant id, "w": weight | amount in minor units }]
  spent_on TEXT,                          -- YYYY-MM-DD, optional
  created_by TEXT,                        -- participant id of who entered it
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_expenses_poll ON expenses(poll_id, instance_id);
CREATE INDEX IF NOT EXISTS idx_expenses_paid_by ON expenses(paid_by);
CREATE INDEX IF NOT EXISTS idx_expenses_created_by ON expenses(created_by);
