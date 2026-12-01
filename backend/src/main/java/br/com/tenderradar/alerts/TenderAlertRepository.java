package br.com.tenderradar.alerts;

import br.com.tenderradar.domain.tenders.TenderSource;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.UUID;

interface TenderAlertRepository extends JpaRepository<TenderAlert, UUID> {
    List<TenderAlert> findTop50BySourceOrderByCreatedAtDescIdDesc(TenderSource source);
}
