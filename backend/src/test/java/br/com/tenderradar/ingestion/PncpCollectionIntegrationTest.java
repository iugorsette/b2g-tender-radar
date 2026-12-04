package br.com.tenderradar.ingestion;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import br.com.tenderradar.domain.tenders.TenderSource;
import br.com.tenderradar.messaging.TenderEventPublisher;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.amqp.AmqpException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named = "RADAR_INTEGRATION_TESTS", matches = "true")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.NONE, properties = {
        "radar.ingestion.enabled=false",
        "radar.ingestion.source=pncp",
        "radar.pncp.modalities=6",
        "radar.pncp.lookback-days=2",
        "radar.pncp.max-pages=2",
        "spring.rabbitmq.listener.simple.auto-startup=false",
        "radar.outbox.interval-ms=3600000"
})
class PncpCollectionIntegrationTest {
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 4);
    private static final LocalDate CLOSED = TODAY.minusDays(1);

    @Autowired IngestionService ingestion;
    @Autowired PncpCollectionRepository repository;
    @Autowired JdbcClient jdbc;
    @MockitoBean PncpHttpTenderClient client;
    @MockitoBean TenderEventPublisher publisher;

    @BeforeEach
    void resetProgress() {
        jdbc.sql("delete from pncp_collection_run").update();
        jdbc.sql("delete from pncp_collection_periods").update();
        when(client.today()).thenReturn(TODAY);
        when(client.fetchPage(any(), eq(6), anyLong())).thenReturn(page(0));
    }

    @Test
    void exposesProgressWhileWorkingAndResumesADayOutsideTheRecentWindow() throws Exception {
        var started = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        when(client.fetchPage(CLOSED, 6, 1)).thenAnswer(invocation -> {
            started.countDown();
            assertThat(release.await(10, TimeUnit.SECONDS)).isTrue();
            return page(2, tender(1));
        });

        var first = trigger();
        assertThat(first.status()).isEqualTo(PncpCollection.State.QUEUED);
        try {
            assertThat(started.await(10, TimeUnit.SECONDS)).isTrue();
            var running = ingestion.status().orElseThrow();
            assertThat(running.status()).isEqualTo(PncpCollection.State.RUNNING);
            assertThat(running.currentDay()).isEqualTo(CLOSED);
            assertThat(running.currentPage()).isEqualTo(1);
            assertThat(trigger().correlationId()).isEqualTo(first.correlationId());
        } finally {
            release.countDown();
        }
        var partial = finished(first.correlationId());
        assertThat(partial.status()).isEqualTo(PncpCollection.State.PARTIAL);
        assertThat(partial.oldestPending()).isEqualTo(CLOSED);
        assertThat(partial.pages()).isEqualTo(2);
        assertThat(partial.published()).isEqualTo(1);
        verify(client, never()).fetchPage(CLOSED, 6, 2);

        when(client.today()).thenReturn(TODAY.plusDays(2));
        when(client.fetchPage(CLOSED, 6, 2)).thenReturn(page(2, tender(2)));
        var second = trigger();
        assertThat(finished(second.correlationId()).published()).isEqualTo(1);
        verify(client).fetchPage(CLOSED, 6, 2);
        assertThat(repository.oldestClosed(TODAY.plusDays(2), 6, List.of()).orElseThrow().day()).isEqualTo(TODAY);
    }

    @Test
    void republishesTheSamePageAfterAConfirmationFailureAndRevisitsTheOpenDayAfterItCloses() throws Exception {
        var firstTender = tender(3);
        var secondTender = tender(4);
        when(client.fetchPage(CLOSED, 6, 1)).thenReturn(page(1, firstTender, secondTender));
        doThrow(new AmqpException("broker unavailable")).doNothing().when(publisher).publishRaw(any(), any(), eq(secondTender));

        var failed = finished(trigger().correlationId());
        assertThat(failed.status()).isEqualTo(PncpCollection.State.PARTIAL);
        assertThat(failed.oldestPending()).isEqualTo(CLOSED);
        assertThat(failed.published()).isZero();
        assertThat(repository.oldestClosed(TODAY, 6, List.of()).orElseThrow().nextPage()).isEqualTo(1);

        var retry = finished(trigger().correlationId());
        assertThat(retry.status()).isEqualTo(PncpCollection.State.COMPLETED);
        assertThat(retry.published()).isEqualTo(2);
        verify(client, times(2)).fetchPage(CLOSED, 6, 1);
        verify(publisher, times(2)).publishRaw(any(), any(), eq(firstTender));

        when(client.today()).thenReturn(TODAY.plusDays(1));
        finished(trigger().correlationId());
        verify(client, times(3)).fetchPage(TODAY, 6, 1);
    }

    private PncpCollection.Progress trigger() {
        return (PncpCollection.Progress) ingestion.trigger(null);
    }

    private PncpCollection.Progress finished(UUID id) throws InterruptedException {
        for (int attempt = 0; attempt < 200; attempt++) {
            var progress = ingestion.status().orElseThrow();
            if (id.equals(progress.correlationId()) && !progress.status().active()) {
                return progress;
            }
            Thread.sleep(50);
        }
        throw new AssertionError("A coleta PNCP não encerrou: " + ingestion.status());
    }

    private static PncpHttpTenderClient.TenderPage page(long totalPages, TenderSnapshot... tenders) {
        return new PncpHttpTenderClient.TenderPage(List.of(tenders), totalPages, 0);
    }

    private static TenderSnapshot tender(int sequence) {
        String id = "00838653000106-1-" + sequence + "/2026";
        return new TenderSnapshot("3204557", "1/2026", "PREGÃO", "Compra", "Equipamentos", "ES", null,
                TenderSnapshot.sourceUrlForPncp(id), TenderSource.PNCP, id, "Órgão", "Divulgada no PNCP");
    }
}
