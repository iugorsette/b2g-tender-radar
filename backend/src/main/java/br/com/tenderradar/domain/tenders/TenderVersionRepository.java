package br.com.tenderradar.domain.tenders;

import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.UUID;

public interface TenderVersionRepository extends JpaRepository<TenderVersion, UUID> {
    List<TenderVersion> findByTenderIdOrderByRevisionDesc(UUID tenderId);
}
