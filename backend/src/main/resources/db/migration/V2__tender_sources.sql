alter table tenders
    add column source varchar(8) not null default 'MOCK',
    add column source_id varchar(40),
    add column publisher varchar(500),
    add column source_status varchar(120),
    add constraint tenders_source_check check (source in ('MOCK', 'PNCP')),
    add constraint tenders_pncp_reference_check check (
        source <> 'PNCP' or (source_id is not null and source_url is not null)
    );

create index tenders_source_updated_idx on tenders (source, updated_at desc, id);

alter table tender_alerts
    add column source varchar(8) not null default 'MOCK',
    add constraint tender_alerts_source_check check (source in ('MOCK', 'PNCP'));

create index tender_alerts_source_recent_idx on tender_alerts (source, created_at desc, id desc);
