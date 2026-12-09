package br.com.tenderradar.participation;

import br.com.tenderradar.participation.Participation.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
class ParticipationRepository {
    record Refresh(UUID tenderId, String sourceId, Instant leaseUntil, Official previous) {}

    private static final String SELECT = """
            select p.*, t.title, t.publisher, t.uf, t.source, t.source_url, t.status, t.source_status,
                   t.revision as tender_revision, t.updated_at as tender_updated_at,
                   coalesce(o.revision, 0) as official_revision,
                   %s as data, o.checked_at, coalesce(o.failed, false) as failed
            from participations p join tenders t on t.id = p.tender_id
            left join participation_pncp o on o.tender_id = p.tender_id
            where p.account = :account
            """;

    private final JdbcClient jdbc;
    private final ObjectMapper json;

    ParticipationRepository(JdbcClient jdbc, ObjectMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    List<Entry> list(String account) {
        return jdbc.sql(SELECT.formatted("o.data - 'items'")
                        + " order by p.updated_at desc, p.tender_id")
                .param("account", account).query(this::entry).list();
    }

    Optional<Entry> find(String account, UUID id) {
        return jdbc.sql(SELECT.formatted("o.data") + " and p.tender_id = :id")
                .param("account", account).param("id", id).query(this::entry).optional();
    }

    boolean create(String account, UUID id) {
        return jdbc.sql("""
                insert into participations (account, tender_id, work, reviewed_tender_revision, reviewed_official_revision)
                select :account, t.id, cast(:work as jsonb), t.revision, coalesce(o.revision, 0)
                from tenders t left join participation_pncp o on o.tender_id = t.id where t.id = :id
                on conflict (account, tender_id) do nothing
                """).param("account", account).param("id", id).param("work", encode(Work.empty())).update() == 1;
    }

    void enqueue(UUID id) {
        jdbc.sql("""
                insert into participation_pncp (tender_id)
                select id from tenders where id = :id and source = 'PNCP'
                on conflict (tender_id) do nothing
                """).param("id", id).update();
    }

    boolean update(String account, UUID id, int version, Work work, int tenderSeen, int officialSeen) {
        return jdbc.sql("""
                update participations
                set version = version + 1, work = cast(:work as jsonb), updated_at = now(),
                    reviewed_tender_revision = :tenderSeen, reviewed_official_revision = :officialSeen
                where account = :account and tender_id = :id and version = :version
                """).param("account", account).param("id", id).param("version", version)
                .param("work", encode(work)).param("tenderSeen", tenderSeen).param("officialSeen", officialSeen)
                .update() == 1;
    }

    void record(String account, UUID id, int version, String message) {
        jdbc.sql("""
                insert into participation_history (account, tender_id, version, message)
                values (:account, :id, :version, :message)
                """).param("account", account).param("id", id).param("version", version)
                .param("message", message).update();
    }

    List<History> history(String account, UUID id, int version) {
        return jdbc.sql("""
                select version, happened_at, message from participation_history
                where account = :account and tender_id = :id and version <= :version
                order by version desc
                """).param("account", account).param("id", id).param("version", version)
                .query((rs, row) -> new History(rs.getInt("version"), instant(rs, "happened_at"),
                        rs.getString("message"))).list();
    }

    Optional<Refresh> claim() {
        return jdbc.sql("""
                with candidate as (
                    select o.tender_id, t.source_id
                    from participation_pncp o join tenders t on t.id = o.tender_id
                    where o.next_attempt_at <= now() and exists (
                        select 1 from participations p
                        where p.tender_id = o.tender_id and p.work->>'stage' <> 'CLOSED'
                    )
                    order by o.next_attempt_at, o.tender_id
                    limit 1 for update of o skip locked
                )
                update participation_pncp o set next_attempt_at = now() + interval '5 minutes'
                from candidate c where o.tender_id = c.tender_id
                returning o.tender_id, c.source_id, o.next_attempt_at, o.data
                """).query((rs, row) -> new Refresh(rs.getObject("tender_id", UUID.class),
                        rs.getString("source_id"), instant(rs, "next_attempt_at"),
                        decode(rs.getString("data"), Official.class))).optional();
    }

    void refreshed(Refresh refresh, Official data, boolean detailsRead, boolean failed) {
        jdbc.sql("""
                update participation_pncp
                set revision = revision + :change, data = cast(:data as jsonb),
                    checked_at = case when :detailsRead then now() else checked_at end, failed = :failed,
                    next_attempt_at = now() + interval '15 minutes'
                where tender_id = :id and next_attempt_at = :lease
                """).param("id", refresh.tenderId()).param("data", encode(data))
                .param("change", data.changedFrom(refresh.previous()) ? 1 : 0)
                .param("detailsRead", detailsRead).param("failed", failed)
                .param("lease", refresh.leaseUntil().atOffset(java.time.ZoneOffset.UTC)).update();
    }

    void failed(Refresh refresh) {
        jdbc.sql("""
                update participation_pncp set failed = true, next_attempt_at = now() + interval '15 minutes'
                where tender_id = :id and next_attempt_at = :lease
                """).param("id", refresh.tenderId())
                .param("lease", refresh.leaseUntil().atOffset(java.time.ZoneOffset.UTC)).update();
    }

    private Entry entry(ResultSet rs, int row) throws SQLException {
        return new Entry(rs.getObject("tender_id", UUID.class), rs.getString("title"), rs.getString("publisher"),
                rs.getString("uf"), rs.getString("source"), rs.getString("source_url"), rs.getString("status"),
                rs.getString("source_status"), instant(rs, "tender_updated_at"), rs.getInt("tender_revision"),
                rs.getInt("official_revision"),
                rs.getInt("reviewed_tender_revision"), rs.getInt("reviewed_official_revision"), rs.getInt("version"),
                decode(rs.getString("work"), Work.class), decode(rs.getString("data"), Official.class),
                instant(rs, "checked_at"), rs.getBoolean("failed"), instant(rs, "updated_at"));
    }

    private String encode(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Não foi possível gravar a ficha.", e);
        }
    }

    private <T> T decode(String value, Class<T> type) {
        try {
            return value == null ? null : json.readValue(value, type);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Não foi possível ler a ficha.", e);
        }
    }

    private static Instant instant(ResultSet rs, String column) throws SQLException {
        OffsetDateTime value = rs.getObject(column, OffsetDateTime.class);
        return value == null ? null : value.toInstant();
    }
}
