package br.com.tenderradar.domain.tenders;

import br.com.tenderradar.alerts.AlertService;
import br.com.tenderradar.alerts.ProfilesService;
import br.com.tenderradar.alerts.TenderAlert;
import br.com.tenderradar.messaging.RawTenderPublishedEvent;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.data.domain.PageRequest;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@EnabledIfEnvironmentVariable(named = "RADAR_INTEGRATION_TESTS", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE, properties = {
        "radar.ingestion.enabled=false",
        "radar.ingestion.source=mock",
        "spring.rabbitmq.listener.simple.auto-startup=false",
        "radar.outbox.interval-ms=3600000"
})
class TenderProcessorIntegrationTest {
    @Autowired TenderProcessor processor;
    @Autowired TenderRepository tenders;
    @Autowired TenderVersionRepository versions;
    @Autowired TenderContentHash hash;
    @Autowired ProfilesService profiles;
    @Autowired AlertService alerts;
    @Autowired JdbcClient jdbc;
    @Autowired ObjectMapper json;

    private final Instant originalTime = Instant.parse("2026-01-01T12:00:00Z");
    private final String processNumber = UUID.randomUUID().toString();
    private final UUID correlationId = UUID.randomUUID();

    @Test
    void repeatedDeliveryAndRepeatedContentHaveOneVersionAndOneAlert() {
        var profile = watch();
        try {
            var original = event("Compra de notebooks.", 0);
            processor.process(original);
            processor.process(original);
            var sameContent = event("Compra de notebooks.", 2);
            processor.process(sameContent);

            var tender = find(original);
            assertThat(tender.status()).isEqualTo(TenderStatus.PUBLISHED);
            assertThat(tender.observedAt()).isEqualTo(sameContent.observedAt());
            assertThat(versions.findByTenderIdOrderByRevisionDesc(tender.id())).hasSize(1);
            assertThat(matchingAlerts(profile, tender)).extracting(TenderAlert.View::revision).containsExactly(1);
            assertThat(jdbc.sql("select count(*) from processed_events where event_id in (?, ?)")
                    .params(original.eventId(), sameContent.eventId()).query(Long.class).single()).isEqualTo(2);
        } finally {
            profiles.delete(profile.id());
        }
    }

    @Test
    void versionsAmendmentsAndSuspensionsAndIgnoresOldObservations() throws Exception {
        var profile = watch();
        try {
            var original = event("Compra de notebooks.", 0);
            var amended = event("Compra de notebooks com prazo retificado.", 1);
            var suspended = event("Compra de notebooks. Pregão revogado.", 2);
            processor.process(original);
            processor.process(amended);
            processor.process(suspended);
            processor.process(amended);
            processor.process(event("Compra de notebooks, observação atrasada.", 1));

            var tender = find(original);
            var history = versions.findByTenderIdOrderByRevisionDesc(tender.id());
            assertThat(history).extracting(TenderVersion::status)
                    .containsExactly(TenderStatus.SUSPENDED, TenderStatus.AMENDED, TenderStatus.PUBLISHED);
            assertThat(history).extracting(TenderVersion::contentHash)
                    .containsExactly(suspended.contentHash(), amended.contentHash(), original.contentHash());
            assertThat(matchingAlerts(profile, tender)).extracting(TenderAlert.View::revision)
                    .containsExactly(3, 2, 1);
            var payloads = jdbc.sql("select payload from tender_outbox where payload::jsonb ->> 'tenderId' = ?")
                    .param(tender.id().toString()).query(String.class).list();
            assertThat(payloads).hasSize(2);
            for (String payload : payloads) {
                assertThat(json.readTree(payload).get("correlationId").asText()).isEqualTo(correlationId.toString());
            }
        } finally {
            profiles.delete(profile.id());
        }
    }

    @Test
    void refusesAnEventIdReusedForDifferentContent() {
        var original = event("Compra original.", 0);
        var different = event("Compra alterada.", 1);
        processor.process(original);

        assertThatThrownBy(() -> processor.process(new RawTenderPublishedEvent(original.eventId(), correlationId,
                different.contentHash(), different.observedAt(), different.tender())))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("eventId");
        assertThat(find(original).revision()).isEqualTo(1);
    }

    @Test
    void storesOfficialProvenanceWithoutMergingRecordsThatShareALocalProcess() throws Exception {
        var mock = event("Texto de demonstração.", 0);
        processor.process(mock);

        String id = "10838653000106-1-%06d/2026".formatted(new java.security.SecureRandom().nextInt(100000, 999999));
        var pncp = new TenderSnapshot(mock.tender().ibgeCode(), processNumber, mock.tender().modality(),
                "Edital " + processNumber, "Descrição da publicação oficial.", "SP",
                BigDecimal.valueOf(10000), TenderSnapshot.sourceUrlForPncp(id), TenderSource.PNCP,
                id, "Órgão de exemplo", "Divulgada no PNCP");
        processor.process(new RawTenderPublishedEvent(UUID.randomUUID(), correlationId, hash.calculate(pncp),
                originalTime, pncp));

        var official = tenders.findByCanonicalKey(pncp.canonicalKey()).orElseThrow();
        assertThat(official.id()).isNotEqualTo(find(mock).id());
        assertThat(official.snapshot()).isEqualTo(pncp);
        assertThat(versions.findByTenderIdOrderByRevisionDesc(official.id())).singleElement()
                .satisfies(version -> assertThat(version.snapshot()).isEqualTo(pncp));
        assertThat(tenders.search(TenderSource.PNCP, processNumber, List.of(), List.of(), null,
                null, null, PageRequest.of(0, 20)).getContent())
                .extracting(Tender::id).containsExactly(official.id());

        var legacy = json.readValue("""
                {"ibgeCode":"3550308","processNumber":"123","modality":"pregão",
                 "title":"Edital antigo","description":"Descrição","uf":"SP","estimatedValue":20.00,"sourceUrl":null}
                """, TenderSnapshot.class);
        assertThat(legacy.source()).isEqualTo(TenderSource.MOCK);
        assertThat(legacy.canonicalKey()).isEqualTo("3550308:123:PREGÃO");
        assertThat(hash.calculate(legacy)).isEqualTo("d7575ddc3e646950f3fa1afd5aeed618201d61a299d446d5770a51e5c4d59379");
    }

    @Test
    void claimsConcurrentDeliveriesOnlyOnce() throws Exception {
        var event = event("Entrega duplicada em paralelo.", 0);
        var start = new CountDownLatch(2);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var deliveries = executor.invokeAll(List.of(
                    () -> processAfter(start, event),
                    () -> processAfter(start, event)
            ), 10, TimeUnit.SECONDS);
            for (var delivery : deliveries) {
                delivery.get();
            }
        }
        var tender = find(event);
        assertThat(versions.findByTenderIdOrderByRevisionDesc(tender.id())).hasSize(1);
        assertThat(jdbc.sql("select count(*) from processed_events where event_id = ?")
                .param(event.eventId()).query(Long.class).single()).isEqualTo(1);
    }

    private Void processAfter(CountDownLatch start, RawTenderPublishedEvent event) throws InterruptedException {
        start.countDown();
        start.await();
        processor.process(event);
        return null;
    }

    private RawTenderPublishedEvent event(String description, long secondsLater) {
        var snapshot = new TenderSnapshot("3550308", processNumber, "pregão eletrônico",
                "Equipamentos " + processNumber, description, "SP", BigDecimal.valueOf(10000), null);
        return new RawTenderPublishedEvent(UUID.randomUUID(), correlationId, hash.calculate(snapshot),
                originalTime.plusSeconds(secondsLater), snapshot);
    }

    private Tender find(RawTenderPublishedEvent event) {
        return tenders.findByCanonicalKey(event.tender().canonicalKey()).orElseThrow();
    }

    private ProfilesService.View watch() {
        return profiles.create(new ProfilesService.Settings("Perfil " + processNumber, true,
                List.of(processNumber), List.of("SP"), null, BigDecimal.valueOf(10000)));
    }

    private List<TenderAlert.View> matchingAlerts(ProfilesService.View profile, Tender tender) {
        return alerts.recent().stream().filter(alert ->
                alert.profileId().equals(profile.id()) && alert.tenderId().equals(tender.id())).toList();
    }
}
