package br.com.tenderradar.alerts;

import br.com.tenderradar.domain.tenders.Tender;
import br.com.tenderradar.domain.tenders.TenderStatus;
import br.com.tenderradar.domain.tenders.TenderSource;
import jakarta.persistence.*;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "tender_alerts")
public class TenderAlert {
    @Id
    private UUID id;
    private UUID profileId;
    private UUID tenderId;
    private int revision;
    private String profileName;
    private String tenderTitle;
    @Enumerated(EnumType.STRING)
    private TenderStatus status;
    @Enumerated(EnumType.STRING)
    private TenderSource source;
    private Instant createdAt;

    protected TenderAlert() {}

    TenderAlert(WatchProfile profile, Tender tender) {
        id = UUID.randomUUID();
        profileId = profile.id();
        profileName = profile.name();
        tenderId = tender.id();
        tenderTitle = tender.title();
        status = tender.status();
        source = tender.source();
        revision = tender.revision();
        createdAt = tender.updatedAt();
    }

    public record View(UUID id, UUID profileId, String profileName, UUID tenderId,
                       String tenderTitle, TenderStatus status, int revision, Instant createdAt, TenderSource source) {}

    View view() {
        return new View(id, profileId, profileName, tenderId, tenderTitle, status, revision, createdAt, source);
    }
}
