ALTER TABLE game_rounds ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'finished';
CREATE INDEX IF NOT EXISTS idx_rounds_active ON game_rounds(user_id, game, status);
