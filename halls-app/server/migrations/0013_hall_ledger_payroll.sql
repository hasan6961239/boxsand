-- The hall's own accounts, first part: expenses in four groups (equipment,
-- products, workers and staff, other) under ready types or the hall's own;
-- the daily register's opening balance and each day's close; what the owner
-- takes out; and pay: by the day, by the event or by the month, with
-- advances, deductions, bonuses and payments.

-- Every expense in a group, under a type: a ready one (its key) or one the hall added (its id).
ALTER TABLE hall_expenses ADD COLUMN grp TEXT NOT NULL DEFAULT '';
ALTER TABLE hall_expenses ADD COLUMN type TEXT NOT NULL DEFAULT '';
-- Expenses written before the groups go where their category belongs.
UPDATE hall_expenses SET
  grp = CASE category WHEN 'food' THEN 'products' WHEN 'supplies' THEN 'products' WHEN 'wages' THEN 'staff' ELSE 'other' END,
  type = CASE category WHEN 'food' THEN 'catering' WHEN 'supplies' THEN 'supplies' WHEN 'utilities' THEN 'utilities'
    WHEN 'maintenance' THEN 'maintenance' WHEN 'rent' THEN 'rent' WHEN 'wages' THEN 'salaries' WHEN 'marketing' THEN 'marketing' ELSE 'other' END;

-- Types a hall adds to a group. Retired ones stay, so the expenses that name them keep their name.
CREATE TABLE expense_types (
  id TEXT PRIMARY KEY,
  hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  grp TEXT NOT NULL CHECK (grp IN ('equipment', 'products', 'staff', 'other')),
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX expense_types_hall ON expense_types (hall_id, grp);

-- The money the hall had on the day its register starts (no day: from its first record).
ALTER TABLE halls ADD COLUMN cash_opening INTEGER NOT NULL DEFAULT 0;
ALTER TABLE halls ADD COLUMN cash_opening_date TEXT;

-- The end of a day: the money counted against what the register says. The difference carries on.
CREATE TABLE day_closes (
  id TEXT PRIMARY KEY,
  hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  expected INTEGER NOT NULL,
  counted INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE (hall_id, date)
);

-- What the owner takes out of the hall's money: less money, not an expense.
CREATE TABLE owner_withdrawals (
  id TEXT PRIMARY KEY,
  hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX owner_withdrawals_hall ON owner_withdrawals (hall_id, date);

-- How each employee is paid: an amount per event or per day (the shift's wage), or a salary each month.
ALTER TABLE hall_staff ADD COLUMN pay_type TEXT NOT NULL DEFAULT 'event' CHECK (pay_type IN ('event', 'daily', 'monthly'));
ALTER TABLE hall_staff ADD COLUMN salary INTEGER NOT NULL DEFAULT 0;
-- When a day's wage was marked paid: the day the money left (older ones: the day of work).
ALTER TABLE staff_shifts ADD COLUMN paid_at INTEGER;

-- Money matters of an employee, each counted in a month of pay:
-- advance and payment are money given (advance: before the pay is due), deduction lowers the pay, bonus raises it.
CREATE TABLE staff_entries (
  id TEXT PRIMARY KEY,
  hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL REFERENCES hall_staff(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('advance', 'deduction', 'bonus', 'payment')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  date TEXT NOT NULL,
  month TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX staff_entries_hall ON staff_entries (hall_id, month);
CREATE INDEX staff_entries_staff ON staff_entries (staff_id, month);
