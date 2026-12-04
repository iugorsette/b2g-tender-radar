package br.com.tenderradar.ingestion;

import br.com.tenderradar.messaging.TenderEventPublisher;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;

@Service
public class IngestionService {
    public sealed interface TriggerResult permits Result, PncpCollection.Progress {}
    public record Result(UUID correlationId, int published, boolean truncated, int skipped) implements TriggerResult {}
    public static class Busy extends RuntimeException {}

    private final TenderSourceClient source;
    private final Optional<PncpCollection> pncp;
    private final TenderEventPublisher publisher;
    private final ReentrantLock collection = new ReentrantLock();

    public IngestionService(TenderSourceClient source, Optional<PncpCollection> pncp, TenderEventPublisher publisher) {
        this.source = source;
        this.pncp = pncp;
        this.publisher = publisher;
    }

    public TriggerResult trigger(MockPncpTenderClient.Stage stage) {
        if (source instanceof MockPncpTenderClient mock) {
            return collectMock(mock, stage);
        }
        if (stage != null) {
            throw new IllegalArgumentException("O parâmetro stage pertence à fonte mock.");
        }
        return pncp.orElseThrow().enqueue();
    }

    public Optional<PncpCollection.Progress> status() {
        return pncp.flatMap(PncpCollection::status);
    }

    private Result collectMock(MockPncpTenderClient mock, MockPncpTenderClient.Stage stage) {
        if (!collection.tryLock()) {
            throw new Busy();
        }
        try {
            if (stage != null) {
                mock.select(stage);
            }
            var correlationId = UUID.randomUUID();
            var observedAt = Instant.now().truncatedTo(ChronoUnit.MICROS);
            var batch = mock.fetch();
            for (var snapshot : batch) {
                publisher.publishRaw(correlationId, observedAt, snapshot);
            }
            return new Result(correlationId, batch.size(), false, 0);
        } finally {
            collection.unlock();
        }
    }
}
