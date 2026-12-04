package br.com.tenderradar.ingestion;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Repository
@ConditionalOnProperty(name = "radar.ingestion.source", havingValue = "pncp", matchIfMissing = true)
class PncpCollectionRepository {
    record Run(UUID correlationId, String configKey, LocalDate referenceDay, PncpCollection.State state,
               int stepsDone, int totalSteps, int pages, int published, int skipped,
               LocalDate currentDay, Integer currentModality, Long currentPage, String error) {}

    record Period(LocalDate day, int modality, long nextPage, boolean closedScan, UUID lastCompletedRun) {}
    record Pending(int count, LocalDate oldestDay) {}

    private final JdbcClient jdbc;
    private final PncpProperties settings;

    PncpCollectionRepository(JdbcClient jdbc, PncpProperties settings) {
        this.jdbc = jdbc;
        this.settings = settings;
    }

    void enqueue(LocalDate today, int steps, String configKey) {
        jdbc.sql("""
                insert into pncp_collection_run (singleton, correlation_id, config_key, reference_day, status, total_steps)
                values (true, :id, :configKey, :today, 'QUEUED', :steps)
                on conflict (singleton) do update set correlation_id = excluded.correlation_id,
                    config_key = excluded.config_key, reference_day = excluded.reference_day,
                    total_steps = excluded.total_steps, status = 'QUEUED', steps_done = 0,
                    pages = 0, published = 0, skipped = 0, current_day = null,
                    current_modality = null, current_page = null, error = null
                where pncp_collection_run.status not in ('QUEUED', 'RUNNING')
                """).param("id", UUID.randomUUID()).param("configKey", configKey)
                .param("today", today).param("steps", steps).update();
    }

    Optional<Run> current() {
        return jdbc.sql("select * from pncp_collection_run where singleton")
                .query((rs, row) -> new Run(rs.getObject("correlation_id", UUID.class), rs.getString("config_key"),
                        rs.getObject("reference_day", LocalDate.class), PncpCollection.State.valueOf(rs.getString("status")),
                        rs.getInt("steps_done"), rs.getInt("total_steps"), rs.getInt("pages"), rs.getInt("published"),
                        rs.getInt("skipped"), rs.getObject("current_day", LocalDate.class),
                        rs.getObject("current_modality", Integer.class), rs.getObject("current_page", Long.class),
                        rs.getString("error"))).optional();
    }

    void plan(LocalDate today, int modality) {
        scope("""
                insert into pncp_collection_periods (uf, page_size, modality, collection_day)
                select :uf, :pageSize, :modality, day::date
                from generate_series(
                    least(cast(:start as date), coalesce((
                        select max(collection_day) + 1 from pncp_collection_periods
                        where uf = :uf and page_size = :pageSize and modality = :modality
                    ), cast(:start as date))), cast(:today as date), interval '1 day'
                ) as days(day)
                on conflict do nothing
                """).param("modality", modality).param("today", today)
                .param("start", today.minusDays(settings.lookbackDays() - 1L)).update();
    }

    Optional<Period> oldestClosed(LocalDate today, int modality, List<LocalDate> failedDays) {
        return scope("""
                select * from pncp_collection_periods
                where uf = :uf and page_size = :pageSize and modality = :modality
                    and not complete and collection_day < :today and collection_day not in (:failedDays)
                order by failed, collection_day limit 1
                """).param("modality", modality).param("today", today)
                .param("failedDays", failedDays.isEmpty() ? List.of(today) : failedDays)
                .query((rs, row) -> period(rs)).optional();
    }

    Optional<Period> openDay(Run run, int modality) {
        return scope("""
                select * from pncp_collection_periods
                where uf = :uf and page_size = :pageSize and modality = :modality
                    and collection_day = :today and not complete
                    and last_completed_run is distinct from :id
                """).param("modality", modality).param("today", run.referenceDay())
                .param("id", run.correlationId()).query((rs, row) -> period(rs)).optional();
    }

    Pending pending(LocalDate today) {
        return scope("""
                select count(*) as total, min(collection_day) as oldest from pncp_collection_periods
                where uf = :uf and page_size = :pageSize and modality in (:modalities)
                    and not complete and collection_day <= :today
                    and (collection_day < :today or next_page > 1 or last_completed_run is null)
                """).param("modalities", settings.modalities()).param("today", today)
                .query((rs, row) -> new Pending(rs.getInt("total"), rs.getObject("oldest", LocalDate.class))).single();
    }

    boolean startPage(Run run, Period period, long page) {
        return runUpdate("""
                update pncp_collection_run set status = 'RUNNING',
                    current_day = :day, current_modality = :modality, current_page = :page
                where singleton and correlation_id = :id and steps_done = :step and status in ('QUEUED', 'RUNNING')
                """, run).param("day", period.day()).param("modality", period.modality()).param("page", page).update() == 1;
    }

    @Transactional
    boolean confirmPage(Run run, Period period, long nextPage, boolean lastPage, int published, int skipped) {
        if (!advance(run, 1, published, skipped, null)) {
            return false;
        }
        boolean closed = period.day().isBefore(run.referenceDay());
        periodUpdate("""
                update pncp_collection_periods set next_page = :nextPage, closed_scan = :closed,
                    complete = :complete, last_completed_run = :completedRun, failed = false
                where uf = :uf and page_size = :pageSize and modality = :modality and collection_day = :day
                """, period).param("nextPage", nextPage).param("closed", closed)
                .param("complete", closed && lastPage)
                .param("completedRun", lastPage ? run.correlationId() : null).update();
        return true;
    }

    @Transactional
    boolean failPage(Run run, Period period, String error) {
        if (!advance(run, 0, 0, 0, error)) {
            return false;
        }
        periodUpdate("""
                update pncp_collection_periods set failed = true
                where uf = :uf and page_size = :pageSize and modality = :modality and collection_day = :day
                """, period).update();
        return true;
    }

    boolean skipStep(Run run) {
        return advance(run, 0, 0, 0, null);
    }

    void finish(Run run, PncpCollection.State status, String error) {
        runUpdate("""
                update pncp_collection_run set status = :status, error = coalesce(:error, error),
                    current_day = null, current_modality = null, current_page = null
                where singleton and correlation_id = :id and steps_done = :step and status in ('QUEUED', 'RUNNING')
                """, run).param("status", status.name()).param("error", error, java.sql.Types.VARCHAR).update();
    }

    private boolean advance(Run run, int pages, int published, int skipped, String error) {
        return runUpdate("""
                update pncp_collection_run set status = 'RUNNING', steps_done = steps_done + 1,
                    pages = pages + :pages, published = published + :published, skipped = skipped + :skipped,
                    current_day = null, current_modality = null, current_page = null,
                    error = coalesce(:error, error)
                where singleton and correlation_id = :id and steps_done = :step and status in ('QUEUED', 'RUNNING')
                """, run).param("pages", pages).param("published", published).param("skipped", skipped)
                .param("error", error, java.sql.Types.VARCHAR).update() == 1;
    }

    private JdbcClient.StatementSpec scope(String sql) {
        return jdbc.sql(sql).param("uf", settings.uf()).param("pageSize", settings.pageSize());
    }

    private JdbcClient.StatementSpec periodUpdate(String sql, Period period) {
        return scope(sql).param("modality", period.modality()).param("day", period.day());
    }

    private JdbcClient.StatementSpec runUpdate(String sql, Run run) {
        return jdbc.sql(sql).param("id", run.correlationId()).param("step", run.stepsDone());
    }

    private static Period period(ResultSet result) throws SQLException {
        return new Period(result.getObject("collection_day", LocalDate.class), result.getInt("modality"),
                result.getLong("next_page"), result.getBoolean("closed_scan"),
                result.getObject("last_completed_run", UUID.class));
    }
}
