package br.com.tenderradar.domain.tenders;

import jakarta.persistence.criteria.Predicate;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TenderRepository extends JpaRepository<Tender, UUID>, JpaSpecificationExecutor<Tender> {
    Optional<Tender> findByCanonicalKey(String key);

    default Page<Tender> search(TenderSource source, String term, List<String> states, List<String> municipalities,
                                TenderStatus status, BigDecimal minValue, BigDecimal maxValue, Pageable pageable) {
        return findAll((tender, query, cb) -> {
            var filters = new ArrayList<Predicate>();
            filters.add(cb.equal(tender.get("source"), source));
            var locations = new ArrayList<Predicate>(2);
            if (!states.isEmpty()) locations.add(tender.get("uf").in(states));
            if (!municipalities.isEmpty()) locations.add(tender.get("ibgeCode").in(municipalities));
            if (!locations.isEmpty()) filters.add(cb.or(locations.toArray(Predicate[]::new)));
            if (status != null) filters.add(cb.equal(tender.get("status"), status));
            if (minValue != null) filters.add(cb.ge(tender.get("estimatedValue"), minValue));
            if (maxValue != null) filters.add(cb.le(tender.get("estimatedValue"), maxValue));
            if (!term.isEmpty()) {
                filters.add(cb.or(
                        cb.gt(cb.locate(cb.lower(tender.get("title")), term), 0),
                        cb.gt(cb.locate(cb.lower(tender.get("description")), term), 0),
                        cb.gt(cb.locate(cb.lower(tender.get("processNumber")), term), 0),
                        cb.gt(cb.locate(tender.get("sourceId"), term), 0),
                        cb.gt(cb.locate(cb.lower(tender.get("publisher")), term), 0)));
            }
            return cb.and(filters.toArray(Predicate[]::new));
        }, pageable);
    }
}
