CREATE TABLE IF NOT EXISTS gifts (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  collection TEXT,
  image_url TEXT,
  floor_price_nano BIGINT NOT NULL DEFAULT 0,
  rarity TEXT NOT NULL DEFAULT 'common',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cases (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  price_nano BIGINT NOT NULL,
  image_url TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS case_items (
  case_id BIGINT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  gift_id BIGINT NOT NULL REFERENCES gifts(id),
  weight INT NOT NULL CHECK (weight > 0),
  PRIMARY KEY (case_id, gift_id)
);

CREATE TABLE IF NOT EXISTS inventory (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  gift_id BIGINT NOT NULL REFERENCES gifts(id),
  source TEXT NOT NULL,
  source_ref TEXT,
  status TEXT NOT NULL DEFAULT 'owned',
  acquired_price_nano BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_inventory_user ON inventory(user_id, status);

CREATE TABLE IF NOT EXISTS case_opens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  case_id BIGINT NOT NULL REFERENCES cases(id),
  gift_id BIGINT NOT NULL REFERENCES gifts(id),
  price_nano BIGINT NOT NULL,
  seed_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_case_opens_user ON case_opens(user_id, created_at DESC);
