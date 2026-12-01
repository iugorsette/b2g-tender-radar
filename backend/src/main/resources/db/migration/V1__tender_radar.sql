create table tenders (
    id uuid primary key,
    version bigint not null,
    canonical_key text not null unique,
    ibge_code varchar(7) not null,
    process_number varchar(120) not null,
    modality varchar(80) not null,
    title varchar(300) not null,
    description text not null,
    uf varchar(2) not null,
    estimated_value numeric(16, 2) check (estimated_value >= 0),
    source_url varchar(2048),
    status varchar(16) not null check (status in ('PUBLISHED', 'AMENDED', 'SUSPENDED')),
    content_hash varchar(64) not null,
    revision integer not null check (revision > 0),
    observed_at timestamptz not null,
    updated_at timestamptz not null
);

create index tenders_updated_idx on tenders (updated_at desc, id);
create index tenders_uf_updated_idx on tenders (uf, updated_at desc, id);
create index tenders_status_updated_idx on tenders (status, updated_at desc, id);

create table tender_versions (
    id uuid primary key,
    tender_id uuid not null references tenders(id),
    revision integer not null check (revision > 0),
    content_hash varchar(64) not null,
    status varchar(16) not null check (status in ('PUBLISHED', 'AMENDED', 'SUSPENDED')),
    snapshot jsonb not null,
    created_at timestamptz not null,
    unique (tender_id, revision)
);

create table processed_events (
    event_id uuid primary key,
    content_hash varchar(64) not null,
    processed_at timestamptz not null default now()
);

create table watch_profiles (
    id uuid primary key,
    name varchar(120) not null,
    active boolean not null,
    keywords jsonb not null,
    ufs jsonb not null,
    min_value numeric(16, 2) check (min_value >= 0),
    max_value numeric(16, 2) check (max_value >= 0),
    check (min_value <= max_value)
);

create index watch_profiles_active_idx on watch_profiles (id) where active;

create table tender_alerts (
    id uuid primary key,
    profile_id uuid not null references watch_profiles(id) on delete cascade,
    tender_id uuid not null references tenders(id),
    revision integer not null,
    profile_name varchar(120) not null,
    tender_title varchar(300) not null,
    status varchar(16) not null check (status in ('PUBLISHED', 'AMENDED', 'SUSPENDED')),
    created_at timestamptz not null,
    unique (profile_id, tender_id, revision)
);

create index tender_alerts_recent_idx on tender_alerts (created_at desc, id);
create index tender_alerts_tender_idx on tender_alerts (tender_id);

create table tender_outbox (
    event_id uuid primary key,
    payload text not null,
    created_at timestamptz not null default now()
);

create index tender_outbox_pending_idx on tender_outbox (created_at, event_id);
