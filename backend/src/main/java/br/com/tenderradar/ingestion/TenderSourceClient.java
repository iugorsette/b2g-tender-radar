package br.com.tenderradar.ingestion;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import java.util.List;

public interface TenderSourceClient {
    List<TenderSnapshot> fetch();
}
