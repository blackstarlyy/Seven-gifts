CREATE TABLE IF NOT EXISTS pvp_duels (
  id bigserial PRIMARY KEY,
  creator_id bigint NOT NULL REFERENCES users(id),
  opponent_id bigint REFERENCES users(id),
  bet_nano bigint NOT NULL,
  winner_id bigint REFERENCES users(id),
  status text NOT NULL DEFAULT 'open',
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_pvp_status ON pvp_duels(status, created_at DESC);
