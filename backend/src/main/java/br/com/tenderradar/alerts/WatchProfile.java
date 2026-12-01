package br.com.tenderradar.alerts;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.math.BigDecimal;
import java.util.List;
import java.util.UUID;

@Entity
@Table(name = "watch_profiles")
public class WatchProfile {
    @Id
    private UUID id;
    private String name;
    private boolean active;
    @JdbcTypeCode(SqlTypes.JSON)
    private List<String> keywords;
    @JdbcTypeCode(SqlTypes.JSON)
    private List<String> ufs;
    private BigDecimal minValue;
    private BigDecimal maxValue;

    protected WatchProfile() {}

    WatchProfile(ProfilesService.Settings settings) {
        id = UUID.randomUUID();
        update(settings);
    }

    void update(ProfilesService.Settings settings) {
        name = settings.name();
        active = settings.active();
        keywords = settings.keywords();
        ufs = settings.ufs();
        minValue = settings.minValue();
        maxValue = settings.maxValue();
    }

    ProfilesService.Settings settings() {
        return new ProfilesService.Settings(name, active, keywords, ufs, minValue, maxValue);
    }

    UUID id() { return id; }
    String name() { return name; }
}
