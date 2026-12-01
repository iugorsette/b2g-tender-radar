package br.com.tenderradar.ingestion;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import br.com.tenderradar.domain.tenders.TenderSource;
import java.util.List;

public interface TenderSourceClient {
    record Batch(List<TenderSnapshot> snapshots, boolean truncated, int skipped) {}

    class UpstreamUnavailable extends RuntimeException {
        public UpstreamUnavailable(String message) {
            super(message);
        }

        public UpstreamUnavailable(String message, Throwable cause) {
            super(message, cause);
        }
    }

    TenderSource source();
    Batch fetch();
}
