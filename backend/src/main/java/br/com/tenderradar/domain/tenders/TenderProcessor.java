package br.com.tenderradar.domain.tenders;

import br.com.tenderradar.alerts.AlertService;
import br.com.tenderradar.messaging.RawTenderPublishedEvent;
import br.com.tenderradar.messaging.TenderAmendedEvent;
import br.com.tenderradar.messaging.TenderOutbox;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

@Service
public class TenderProcessor {
    private final JdbcClient jdbc;
    private final TenderRepository tenders;
    private final TenderVersionRepository versions;
    private final TenderContentHash hash;
    private final TenderOutbox outbox;
    private final AlertService alerts;

    public TenderProcessor(JdbcClient jdbc, TenderRepository tenders, TenderVersionRepository versions,
                           TenderContentHash hash, TenderOutbox outbox, AlertService alerts) {
        this.jdbc = jdbc;
        this.tenders = tenders;
        this.versions = versions;
        this.hash = hash;
        this.outbox = outbox;
        this.alerts = alerts;
    }

    @Transactional
    public void process(RawTenderPublishedEvent event) {
        if (!hash.calculate(event.tender()).equals(event.contentHash())) {
            throw new IllegalArgumentException("O hash do evento não corresponde ao edital.");
        }
        if (!claim(event)) {
            return;
        }

        var snapshot = event.tender();
        var tender = tenders.findByCanonicalKey(snapshot.canonicalKey()).orElse(null);
        String previousHash = null;

        if (tender == null) {
            tender = new Tender(snapshot, event.contentHash(), event.observedAt());
        } else {
            if (event.observedAt().isBefore(tender.observedAt())) {
                return;
            }
            previousHash = tender.contentHash();
            if (previousHash.equals(event.contentHash())) {
                tender.observe(event.observedAt());
                return;
            }
            tender.apply(snapshot, event.contentHash(), event.observedAt());
        }

        tenders.saveAndFlush(tender);
        versions.save(new TenderVersion(tender));
        alerts.recordMatches(tender, snapshot);

        if (previousHash != null) {
            outbox.enqueue(new TenderAmendedEvent(UUID.randomUUID(), event.correlationId(), event.eventId(),
                    tender.id(), tender.canonicalKey(), tender.revision(), previousHash, tender.contentHash(),
                    tender.status(), tender.updatedAt()));
        }
    }

    private boolean claim(RawTenderPublishedEvent event) {
        int inserted = jdbc.sql("""
                insert into processed_events (event_id, content_hash) values (?, ?)
                on conflict (event_id) do nothing
                """).params(event.eventId(), event.contentHash()).update();
        if (inserted == 1) {
            return true;
        }
        String stored = jdbc.sql("select content_hash from processed_events where event_id = ?")
                .param(event.eventId()).query(String.class).single();
        if (!stored.equals(event.contentHash())) {
            throw new IllegalArgumentException("O eventId já está associado a outro conteúdo.");
        }
        return false;
    }
}
