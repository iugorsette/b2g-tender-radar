package br.com.tenderradar.participation;

import br.com.tenderradar.domain.tenders.*;
import br.com.tenderradar.messaging.RawTenderPublishedEvent;
import br.com.tenderradar.participation.Participation.Official;
import br.com.tenderradar.participation.Participation.OfficialItem;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@EnabledIfEnvironmentVariable(named = "RADAR_INTEGRATION_TESTS", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE, properties = {
        "radar.ingestion.enabled=false", "radar.ingestion.source=mock",
        "spring.rabbitmq.listener.simple.auto-startup=false", "radar.outbox.interval-ms=3600000"
})
@Transactional
class ParticipationIntegrationTest {
    @Autowired ParticipationRepository repository;
    @Autowired ParticipationService service;
    @Autowired TenderRepository tenders;
    @Autowired TenderProcessor processor;
    @Autowired TenderContentHash hash;
    @Autowired JdbcClient jdbc;

    @Test
    void establishesReferenceAndRetainsLastKnownDataThroughFailuresAndRetomada() {
        String sourceId = "00838653000106-1-000685/2026";
        var snapshot = new TenderSnapshot("3204559", "77/2026", "Pregão eletrônico", "Compra de equipamentos",
                "Compra de equipamentos.", "ES", null, TenderSnapshot.sourceUrlForPncp(sourceId),
                TenderSource.PNCP, sourceId, "Órgão", "Divulgada no PNCP");
        processor.process(new RawTenderPublishedEvent(UUID.randomUUID(), UUID.randomUUID(), hash.calculate(snapshot),
                Instant.parse("2026-12-01T12:00:00Z"), snapshot));
        UUID id = tenders.findByCanonicalKey(snapshot.canonicalKey()).orElseThrow().id();
        assertThat(service.follow("reader", id).entry().needsReview()).isFalse();
        assertThat(service.follow("operator", id).entry().needsReview()).isFalse();

        Instant deadline = Instant.parse("2026-12-08T17:30:00Z");
        var items = List.of(new OfficialItem(1, "Mesa"));
        var published = new Official(null, deadline, "Divulgada no PNCP", false, null, items, true, true);
        repository.refreshed(claim(id), published, true, false);
        assertThat(repository.claim()).isEmpty();
        assertThat(current("reader", id).official()).isEqualTo(published);
        assertThat(current("reader", id).needsReview()).isFalse();

        due(id);
        var suspended = new Official(null, deadline, "Suspensa", true, null, items, true, true);
        repository.refreshed(claim(id), suspended, true, false);
        assertThat(current("reader", id).official()).isEqualTo(suspended);
        assertThat(current("reader", id).needsReview()).isTrue();

        due(id);
        repository.failed(claim(id));
        assertThat(current("reader", id).failed()).isTrue();
        assertThat(current("reader", id).official()).isEqualTo(suspended);

        due(id);
        var restored = new Official(null, deadline.plusSeconds(86400), "Divulgada no PNCP", false, null, items, true, true);
        repository.refreshed(claim(id), restored, true, false);
        var entry = current("reader", id);
        assertThat(entry.failed()).isFalse();
        assertThat(entry.official()).isEqualTo(restored);
        assertThat(entry.officialRevision()).isEqualTo(2);
        assertThatThrownBy(() -> service.review("reader", id, 0, entry.tenderRevision(), 1))
                .isInstanceOf(ParticipationService.Conflict.class);
        assertThat(service.review("reader", id, 0, entry.tenderRevision(), 2).entry().needsReview()).isFalse();
        assertThat(current("operator", id).needsReview()).isTrue();
    }

    private Participation.Entry current(String account, UUID id) {
        return service.find(account, id).orElseThrow().entry();
    }

    private ParticipationRepository.Refresh claim(UUID id) {
        var candidate = repository.claim().orElseThrow();
        assertThat(candidate.tenderId()).isEqualTo(id);
        return candidate;
    }

    private void due(UUID id) {
        jdbc.sql("update participation_pncp set next_attempt_at = now() where tender_id = :id")
                .param("id", id).update();
    }
}
