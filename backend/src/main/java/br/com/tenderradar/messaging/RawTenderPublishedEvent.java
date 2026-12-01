package br.com.tenderradar.messaging;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

public record RawTenderPublishedEvent(
        UUID eventId, UUID correlationId, String contentHash, Instant observedAt, TenderSnapshot tender
) {
    public RawTenderPublishedEvent {
        Objects.requireNonNull(eventId);
        Objects.requireNonNull(correlationId);
        Objects.requireNonNull(observedAt);
        Objects.requireNonNull(tender);
        if (contentHash == null || !contentHash.matches("[0-9a-f]{64}")) {
            throw new IllegalArgumentException("Hash SHA-256 inválido.");
        }
    }
}
