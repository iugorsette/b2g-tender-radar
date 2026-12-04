package br.com.tenderradar.ingestion;

import br.com.tenderradar.ingestion.PncpCollectionRepository.Period;
import br.com.tenderradar.ingestion.PncpCollectionRepository.Run;
import br.com.tenderradar.messaging.TenderEventPublisher;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@Component
@ConditionalOnProperty(name = "radar.ingestion.source", havingValue = "pncp", matchIfMissing = true)
public class PncpCollection {
    public enum State {
        QUEUED, RUNNING, COMPLETED, PARTIAL, FAILED;

        boolean active() {
            return this == QUEUED || this == RUNNING;
        }
    }

    public record Progress(UUID correlationId, State status, int stepsDone, int totalSteps, int pages,
                           int published, int skipped, int pendingPeriods, LocalDate oldestPending,
                           LocalDate currentDay, Integer currentModality, Long currentPage,
                           String error) implements IngestionService.TriggerResult {}

    private static final Logger log = LoggerFactory.getLogger(PncpCollection.class);
    private static final int WORKER_LOCK = 726499031;
    private final ExecutorService executor = Executors.newSingleThreadExecutor(Thread.ofVirtual().name("pncp-coleta").factory());
    private final AtomicBoolean working = new AtomicBoolean();
    private final PncpCollectionRepository repository;
    private final PncpHttpTenderClient client;
    private final PncpProperties settings;
    private final TenderEventPublisher publisher;
    private final JdbcTemplate jdbc;

    PncpCollection(PncpCollectionRepository repository, PncpHttpTenderClient client, PncpProperties settings,
                   TenderEventPublisher publisher, JdbcTemplate jdbc) {
        this.repository = repository;
        this.client = client;
        this.settings = settings;
        this.publisher = publisher;
        this.jdbc = jdbc;
    }

    Progress enqueue() {
        repository.enqueue(client.today(), settings.maxPages() * settings.modalities().size(), configKey());
        var queued = status().orElseThrow();
        poll();
        return queued;
    }

    Optional<Progress> status() {
        return repository.current().map(run -> {
            var pending = repository.pending(client.today());
            return new Progress(run.correlationId(), run.state(), run.stepsDone(), run.totalSteps(), run.pages(),
                    run.published(), run.skipped(), pending.count(), pending.oldestDay(), run.currentDay(),
                    run.currentModality(), run.currentPage(), run.error());
        });
    }

    @Scheduled(fixedDelay = 1000)
    void poll() {
        if (executor.isShutdown() || !working.compareAndSet(false, true)) {
            return;
        }
        executor.execute(() -> {
            try {
                repository.current().filter(run -> run.state().active()).ifPresent(ignored -> workExclusively());
            } catch (RuntimeException error) {
                log.error("A coleta PNCP ficou pendente para retomada.", error);
            } finally {
                working.set(false);
            }
        });
    }

    @PreDestroy
    void stop() {
        executor.shutdownNow();
    }

    private void workExclusively() {
        jdbc.execute((ConnectionCallback<Void>) connection -> {
            if (!workerLock(connection, true)) {
                return null;
            }
            try {
                repository.current().filter(run -> run.state().active()).ifPresent(this::process);
            } finally {
                workerLock(connection, false);
            }
            return null;
        });
    }

    private static boolean workerLock(Connection connection, boolean acquire) throws SQLException {
        String sql = acquire ? "select pg_try_advisory_lock(?)" : "select pg_advisory_unlock(?)";
        try (var statement = connection.prepareStatement(sql)) {
            statement.setLong(1, WORKER_LOCK);
            try (var result = statement.executeQuery()) {
                return result.next() && result.getBoolean(1);
            }
        }
    }

    private void process(Run initial) {
        if (!initial.configKey().equals(configKey())) {
            repository.finish(initial, State.FAILED, "A configuração mudou. Inicie uma nova coleta para este recorte.");
            return;
        }
        for (int modality : settings.modalities()) {
            repository.plan(initial.referenceDay(), modality);
        }
        Map<Integer, List<LocalDate>> failed = new HashMap<>();
        Run run = initial;
        while (!executor.isShutdown() && run.stepsDone() < run.totalSteps()) {
            int modality = settings.modalities().get(run.stepsDone() % settings.modalities().size());
            var failedDays = failed.computeIfAbsent(modality, ignored -> new ArrayList<>());
            var selected = selectPeriod(run, modality, failedDays);
            boolean advanced = selected.isPresent()
                    ? processPage(run, selected.get(), failedDays)
                    : repository.skipStep(run);
            if (!advanced) {
                return;
            }
            run = repository.current().orElseThrow();
            if (!run.correlationId().equals(initial.correlationId())) {
                return;
            }
        }
        if (!executor.isShutdown()) {
            boolean pending = repository.pending(client.today()).count() > 0;
            State state = run.error() != null && run.pages() == 0 ? State.FAILED
                    : pending || run.error() != null ? State.PARTIAL : State.COMPLETED;
            repository.finish(run, state, null);
        }
    }

    private Optional<Period> selectPeriod(Run run, int modality, List<LocalDate> failedDays) {
        var today = run.referenceDay();
        boolean lastSlot = settings.maxPages() > 1
                && run.stepsDone() / settings.modalities().size() == settings.maxPages() - 1;
        var open = failedDays.contains(today) ? Optional.<Period>empty() : repository.openDay(run, modality);
        if (lastSlot && open.isPresent()) {
            return open;
        }
        return repository.oldestClosed(today, modality, failedDays).or(() -> open);
    }

    private boolean processPage(Run run, Period period, List<LocalDate> failedDays) {
        boolean closed = period.day().isBefore(run.referenceDay());
        long page = closed && !period.closedScan() ? 1 : period.nextPage();
        if (!repository.startPage(run, period, page)) {
            return false;
        }
        try {
            var observedAt = Instant.now().truncatedTo(ChronoUnit.MICROS);
            var result = client.fetchPage(period.day(), period.modality(), page);
            if (executor.isShutdown()) {
                return false;
            }
            for (var snapshot : result.snapshots()) {
                publisher.publishRaw(run.correlationId(), observedAt, snapshot);
            }
            // An offset past the last page can mean the source shifted. Restart that day to reconcile it.
            boolean moved = page > 1 && page > result.totalPages();
            boolean last = !moved && page >= result.totalPages();
            long next = moved || last ? 1 : page + 1;
            return repository.confirmPage(run, period, next, last, result.snapshots().size(), result.skipped());
        } catch (TenderSourceClient.UpstreamUnavailable | AmqpException error) {
            if (executor.isShutdown()) {
                return false;
            }
            log.warn("Página PNCP pendente: data={}, modalidade={}, página={}, correlationId={}",
                    period.day(), period.modality(), page, run.correlationId(), error);
            failedDays.add(period.day());
            String message = error instanceof AmqpException
                    ? "O RabbitMQ não confirmou a página. Ela continua pendente."
                    : "O PNCP não respondeu com uma página válida. Ela continua pendente.";
            return repository.failPage(run, period, message);
        }
    }

    private String configKey() {
        return settings.uf() + "/" + settings.pageSize() + "/" + settings.modalities() + "/" + settings.maxPages();
    }
}
