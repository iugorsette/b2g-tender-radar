package br.com.tenderradar.domain.tenders;

import jakarta.persistence.*;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "tender_versions")
public class TenderVersion {
    @Id
    private UUID id;
    private UUID tenderId;
    private int revision;
    private String contentHash;
    @Enumerated(EnumType.STRING)
    private TenderStatus status;
    @JdbcTypeCode(SqlTypes.JSON)
    private TenderSnapshot snapshot;
    private Instant createdAt;

    protected TenderVersion() {}

    TenderVersion(Tender tender) {
        id = UUID.randomUUID();
        tenderId = tender.id();
        revision = tender.revision();
        contentHash = tender.contentHash();
        status = tender.status();
        snapshot = tender.snapshot();
        createdAt = tender.updatedAt();
    }

    public int revision() { return revision; }
    public String contentHash() { return contentHash; }
    public TenderStatus status() { return status; }
    public TenderSnapshot snapshot() { return snapshot; }
    public Instant createdAt() { return createdAt; }
}
