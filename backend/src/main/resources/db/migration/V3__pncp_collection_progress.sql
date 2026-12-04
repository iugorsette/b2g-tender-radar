create table pncp_collection_periods (
    uf varchar(2) not null,
    modality integer not null,
    page_size integer not null,
    collection_day date not null,
    next_page bigint not null default 1 check (next_page > 0),
    closed_scan boolean not null default false,
    complete boolean not null default false check (not complete or closed_scan),
    last_completed_run uuid,
    failed boolean not null default false,
    primary key (uf, page_size, modality, collection_day)
);

create index pncp_collection_pending_idx
    on pncp_collection_periods (uf, page_size, modality, failed, collection_day) where not complete;

create table pncp_collection_run (
    singleton boolean primary key check (singleton),
    correlation_id uuid not null,
    config_key text not null,
    reference_day date not null,
    status text not null check (status in ('QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED')),
    steps_done integer not null default 0,
    total_steps integer not null check (total_steps > 0 and steps_done between 0 and total_steps),
    pages integer not null default 0,
    published integer not null default 0,
    skipped integer not null default 0,
    current_day date,
    current_modality integer,
    current_page bigint,
    error text
);
