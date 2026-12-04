package br.com.tenderradar.ingestion;

import br.com.tenderradar.domain.tenders.TenderSource;

public interface TenderSourceClient {
    class UpstreamUnavailable extends RuntimeException {
        public UpstreamUnavailable(String message) {
            super(message);
        }

        public UpstreamUnavailable(String message, Throwable cause) {
            super(message, cause);
        }
    }

    TenderSource source();
}
