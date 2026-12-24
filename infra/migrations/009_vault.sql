alter table gifts add column if not exists tg_gift_id bigint unique;
alter table gifts add column if not exists stars_price integer;
alter table gifts add column if not exists is_unique boolean not null default false;

create table if not exists vault_gifts (
  id bigint generated always as identity primary key,
  saved_id text unique,
  msg_id bigint,
  tg_gift_id bigint,
  unique_slug text unique,
  title text,
  num integer,
  from_tg_id bigint,
  user_id bigint references users(id),
  inventory_id bigint references inventory(id),
  status text not null default 'new',
  raw jsonb,
  created_at timestamptz not null default now()
);

create table if not exists withdraw_jobs (
  id bigint generated always as identity primary key,
  inventory_id bigint not null references inventory(id),
  vault_gift_id bigint references vault_gifts(id),
  user_id bigint not null references users(id),
  to_tg_id bigint not null,
  status text not null default 'pending',
  error text,
  created_at timestamptz not null default now(),
  done_at timestamptz
);
