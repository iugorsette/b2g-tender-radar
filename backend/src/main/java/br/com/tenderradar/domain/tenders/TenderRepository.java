package br.com.tenderradar.domain.tenders;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Optional;
import java.util.UUID;

public interface TenderRepository extends JpaRepository<Tender, UUID> {
    Optional<Tender> findByCanonicalKey(String key);

    @Query("""
            select t from Tender t
            where t.source = :source
              and (:uf is null or t.uf = :uf)
              and (:status is null or t.status = :status)
              and (:term = '' or locate(:term, lower(t.title)) > 0
                   or locate(:term, lower(t.description)) > 0
                   or locate(:term, lower(t.processNumber)) > 0
                   or locate(:term, t.sourceId) > 0
                   or locate(:term, lower(t.publisher)) > 0)
            order by t.updatedAt desc, t.id
            """)
    Page<Tender> search(TenderSource source, String term, String uf, TenderStatus status, Pageable pageable);
}
