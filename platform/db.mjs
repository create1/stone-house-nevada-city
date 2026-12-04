import postgres from "postgres";

/**
 * Tables the app creates for itself on first use. They match the staff_users,
 * audit_log, and interim event_docs sections of platform/schema.sql.
 */
const DDL = `
create table if not exists staff_users (
  id uuid primary key,
  email text not null,
  name text not null,
  role text not null check (role in ('owner', 'marketing', 'event_manager', 'finance', 'door')),
  password_hash text not null,
  mfa_secret_enc text,
  mfa_enabled_at timestamptz,
  mfa_last_step bigint not null default 0,
  session_version integer not null default 1,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  disabled boolean not null default false,
  created_at timestamptz not null default now(),
  last_login_at timestamptz
);
create unique index if not exists staff_users_email_key on staff_users (lower(email));

create table if not exists event_docs (
  id uuid primary key,
  slug text not null unique,
  status text not null,
  doc jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists audit_log (
  id uuid primary key,
  actor_id uuid references staff_users (id),
  action text not null,
  object_type text not null,
  object_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_at_idx on audit_log (created_at desc);
`;

let client;
let ready;

export function sql() {
  client ??= postgres(process.env.DATABASE_URL, {
    max: 1,
    idle_timeout: 10,
    connect_timeout: 15,
    prepare: false,
  });
  return client;
}

export async function database() {
  const db = sql();
  ready ??= db.unsafe(DDL).catch((error) => {
    ready = undefined;
    throw error;
  });
  await ready;
  return db;
}
