ALTER TABLE users ADD COLUMN IF NOT EXISTS last_bonus_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS bonus_streak integer NOT NULL DEFAULT 0;
