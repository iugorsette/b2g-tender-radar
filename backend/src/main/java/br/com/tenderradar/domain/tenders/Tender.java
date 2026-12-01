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
    private TenderStatus status;
    private String contentHash;
    private int revision;
    private Instant observedAt;
    private Instant updatedAt;

    protected Tender() {}

    Tender(TenderSnapshot snapshot, String hash, Instant observedAt) {
        id = UUID.randomUUID();
        canonicalKey = snapshot.canonicalKey();
        ibgeCode = snapshot.ibgeCode();
        processNumber = snapshot.processNumber();
        modality = snapshot.modality();
        apply(snapshot, hash, observedAt);
    }

    void apply(TenderSnapshot snapshot, String hash, Instant observedAt) {
        title = snapshot.title();
        description = snapshot.description();
        uf = snapshot.uf();
        estimatedValue = snapshot.estimatedValue();
        sourceUrl = snapshot.sourceUrl();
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
        return new TenderSnapshot(ibgeCode, processNumber, modality, title, description, uf, estimatedValue, sourceUrl);
    }

    public UUID id() { return id; }
    public String canonicalKey() { return canonicalKey; }
    public String title() { return title; }
    public TenderStatus status() { return status; }
    public String contentHash() { return contentHash; }
    public int revision() { return revision; }
    public Instant observedAt() { return observedAt; }
    public Instant updatedAt() { return updatedAt; }
}
