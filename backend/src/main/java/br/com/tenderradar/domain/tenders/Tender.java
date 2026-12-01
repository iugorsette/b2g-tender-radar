package br.com.tenderradar.domain.tenders;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "tenders")
public class Tender {
    @Id
    private UUID id;
    @Version
    private Long version;
    private String canonicalKey;
    private String ibgeCode;
    private String processNumber;
    private String modality;
    private String title;
    private String description;
    private String uf;
    private BigDecimal estimatedValue;
    private String sourceUrl;
    @Enumerated(EnumType.STRING)
    private TenderSource source;
    private String sourceId;
    private String publisher;
    private String sourceStatus;
    @Enumerated(EnumType.STRING)
    private TenderStatus status;
    private String contentHash;
    private int revision;
    private Instant observedAt;
    private Instant updatedAt;

    protected Tender() {}

    Tender(TenderSnapshot snapshot, String hash, Instant observedAt) {
        id = UUID.randomUUID();
        canonicalKey = snapshot.canonicalKey();
        source = snapshot.source();
        sourceId = snapshot.sourceId();
        apply(snapshot, hash, observedAt);
    }

    void apply(TenderSnapshot snapshot, String hash, Instant observedAt) {
        ibgeCode = snapshot.ibgeCode();
        processNumber = snapshot.processNumber();
        modality = snapshot.modality();
        title = snapshot.title();
        description = snapshot.description();
        uf = snapshot.uf();
        estimatedValue = snapshot.estimatedValue();
        sourceUrl = snapshot.sourceUrl();
        publisher = snapshot.publisher();
        sourceStatus = snapshot.sourceStatus();
        status = TenderStatus.forSnapshot(snapshot, revision > 0);
        contentHash = hash;
        revision++;
        this.observedAt = observedAt;
        updatedAt = Instant.now();
    }

    void observe(Instant timestamp) {
        observedAt = timestamp;
    }

    public TenderSnapshot snapshot() {
        return new TenderSnapshot(ibgeCode, processNumber, modality, title, description, uf, estimatedValue,
                sourceUrl, source, sourceId, publisher, sourceStatus);
    }

    public UUID id() { return id; }
    public TenderSource source() { return source; }
    public String canonicalKey() { return canonicalKey; }
    public String title() { return title; }
    public TenderStatus status() { return status; }
    public String contentHash() { return contentHash; }
    public int revision() { return revision; }
    public Instant observedAt() { return observedAt; }
    public Instant updatedAt() { return updatedAt; }
}
