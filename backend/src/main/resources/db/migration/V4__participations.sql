create table participations (
    account text not null,
    tender_id uuid not null references tenders(id),
    version integer not null default 0 check (version >= 0),
    work jsonb not null,
    reviewed_tender_revision integer not null,
    reviewed_official_revision integer not null,
    updated_at timestamptz not null default now(),
    primary key (account, tender_id)
);

create index participations_tender_idx on participations (tender_id);
create index participations_active_idx on participations (tender_id) where work->>'stage' <> 'CLOSED';

create table participation_history (
    account text not null,
    tender_id uuid not null,
    version integer not null,
    happened_at timestamptz not null default now(),
    message text not null,
    primary key (account, tender_id, version),
    foreign key (account, tender_id) references participations (account, tender_id)
);

create table participation_pncp (
    tender_id uuid primary key references tenders(id),
    data jsonb,
    revision integer not null default 0,
    checked_at timestamptz,
    next_attempt_at timestamptz not null default now(),
    failed boolean not null default false
);

create index participation_pncp_due_idx on participation_pncp (next_attempt_at, tender_id);
