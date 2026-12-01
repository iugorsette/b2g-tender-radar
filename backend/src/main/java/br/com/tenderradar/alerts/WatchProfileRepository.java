package br.com.tenderradar.alerts;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;

import java.util.List;
import java.util.UUID;

interface WatchProfileRepository extends JpaRepository<WatchProfile, UUID> {
    @Lock(LockModeType.PESSIMISTIC_READ)
    List<WatchProfile> findByActiveTrueOrderById();
    List<WatchProfile> findAllByOrderByNameAscIdAsc();
}
