package br.com.tenderradar.messaging;

import br.com.tenderradar.domain.tenders.TenderStatus;
import java.time.Instant;
import java.util.UUID;

public record TenderAmendedEvent(
        UUID eventId, UUID correlationId, UUID sourceEventId, UUID tenderId, String canonicalKey,
        int revision, String previousContentHash, String contentHash, TenderStatus status, Instant occurredAt
) {}
