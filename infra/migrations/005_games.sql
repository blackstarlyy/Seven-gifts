CREATE TABLE IF NOT EXISTS game_rounds (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  game TEXT NOT NULL,
  bet_nano BIGINT NOT NULL,
  payout_nano BIGINT NOT NULL DEFAULT 0,
  detail JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_rounds_user ON game_rounds(user_id, created_at DESC);
