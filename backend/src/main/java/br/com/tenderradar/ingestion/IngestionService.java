package br.com.tenderradar.ingestion;

import br.com.tenderradar.domain.tenders.TenderContentHash;
import br.com.tenderradar.messaging.RawTenderPublishedEvent;
import br.com.tenderradar.messaging.TenderEventPublisher;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.UUID;
import java.util.concurrent.locks.ReentrantLock;

@Service
public class IngestionService {
    public record Result(UUID correlationId, int published, boolean truncated, int skipped) {}
    public static class Busy extends RuntimeException {}

    private final TenderSourceClient source;
    private final TenderContentHash hash;
    private final TenderEventPublisher publisher;
    private final ReentrantLock collection = new ReentrantLock();

    public IngestionService(TenderSourceClient source, TenderContentHash hash, TenderEventPublisher publisher) {
        this.source = source;
        this.hash = hash;
        this.publisher = publisher;
    }

    public Result trigger(MockPncpTenderClient.Stage stage) {
        if (!collection.tryLock()) {
            throw new Busy();
        }
        try {
            if (stage != null) {
                if (!(source instanceof MockPncpTenderClient mock)) {
                    throw new IllegalArgumentException("O parâmetro stage pertence à fonte mock.");
                }
                mock.select(stage);
            }
            var correlationId = UUID.randomUUID();
            var observedAt = Instant.now().truncatedTo(ChronoUnit.MICROS);
            var batch = source.fetch();
            for (var snapshot : batch.snapshots()) {
                publisher.publishRaw(new RawTenderPublishedEvent(UUID.randomUUID(), correlationId,
                        hash.calculate(snapshot), observedAt, snapshot));
            }
            return new Result(correlationId, batch.snapshots().size(), batch.truncated(), batch.skipped());
        } finally {
            collection.unlock();
        }
    }
}
