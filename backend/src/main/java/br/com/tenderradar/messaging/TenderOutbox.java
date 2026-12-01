package br.com.tenderradar.messaging;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.UUID;

@Component
public class TenderOutbox {
    private record Pending(UUID eventId, String payload) {}

    private final JdbcClient jdbc;
    private final TenderEventPublisher publisher;
    private final TransactionTemplate transaction;

    public TenderOutbox(JdbcClient jdbc, TenderEventPublisher publisher, TransactionTemplate transaction) {
        this.jdbc = jdbc;
        this.publisher = publisher;
        this.transaction = transaction;
    }

    public void enqueue(TenderAmendedEvent event) {
        jdbc.sql("insert into tender_outbox (event_id, payload) values (?, ?)")
                .params(event.eventId(), publisher.serialize(event)).update();
    }

    @Scheduled(fixedDelayString = "${radar.outbox.interval-ms}",
            initialDelayString = "${radar.outbox.interval-ms}")
    void relay() {
        for (int i = 0; i < 50; i++) {
            if (!Boolean.TRUE.equals(transaction.execute(status -> publishNext()))) {
                return;
            }
        }
    }

    private boolean publishNext() {
        var pending = jdbc.sql("""
                select event_id, payload from tender_outbox
                order by created_at, event_id limit 1 for update skip locked
                """).query((rs, row) -> new Pending(rs.getObject("event_id", UUID.class),
                rs.getString("payload"))).optional();
        if (pending.isEmpty()) {
            return false;
        }
        var event = pending.get();
        publisher.publishAmended(event.eventId(), event.payload());
        jdbc.sql("delete from tender_outbox where event_id = ?").param(event.eventId()).update();
        return true;
    }
}
