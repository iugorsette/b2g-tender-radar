package br.com.tenderradar.ingestion;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "radar.ingestion.enabled", havingValue = "true", matchIfMissing = true)
public class IngestionScheduler {
    private final IngestionService ingestion;

    public IngestionScheduler(IngestionService ingestion) {
        this.ingestion = ingestion;
    }

    @Scheduled(initialDelayString = "${radar.ingestion.initial-delay-ms}",
            fixedDelayString = "${radar.ingestion.interval-ms}")
    void collect() {
        try {
            ingestion.trigger(null);
        } catch (IngestionService.Busy ignored) {
            // A coleta manual em andamento já cobre esta execução.
        }
    }
}
