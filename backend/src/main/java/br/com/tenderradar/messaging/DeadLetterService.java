package br.com.tenderradar.messaging;

import com.rabbitmq.client.Channel;
import com.rabbitmq.client.GetResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

@Service
public class DeadLetterService {
    public record Failure(String eventId, String correlationId, String reason, String preview,
                          boolean truncated, long replayCount) {}

    private static final Logger log = LoggerFactory.getLogger(DeadLetterService.class);

    private final RabbitTemplate rabbit;
    private final TenderEventPublisher publisher;

    public DeadLetterService(RabbitTemplate rabbit, TenderEventPublisher publisher) {
        this.rabbit = rabbit;
        this.publisher = publisher;
    }

    public List<Failure> list(int limit) {
        return rabbit.execute(channel -> {
            var batch = new ArrayList<GetResponse>();
            try {
                read(channel, limit, batch);
                return batch.stream().map(this::describe).toList();
            } finally {
                for (var item : batch) {
                    channel.basicNack(tag(item), false, true);
                }
            }
        });
    }

    public int replay(int limit) {
        return Objects.requireNonNull(rabbit.execute(channel -> {
            var batch = new ArrayList<GetResponse>();
            int acknowledged = 0;
            try {
                read(channel, limit, batch);
                for (var item : batch) {
                    var props = item.getProps();
                    long attempt = replayCount(item) + 1;
                    try {
                        publisher.replayRaw(item.getBody(), props.getMessageId(), props.getCorrelationId(), attempt);
                    } catch (AmqpException error) {
                        log.warn("Republicação da DLQ falhou: eventId={}, correlationId={}, replayCount={}, confirmedInBatch={}",
                                props.getMessageId(), props.getCorrelationId(), attempt, acknowledged);
                        throw error;
                    }
                    channel.basicAck(tag(item), false);
                    acknowledged++;
                    log.info("Republicação da DLQ confirmada: eventId={}, correlationId={}, replayCount={}",
                            props.getMessageId(), props.getCorrelationId(), attempt);
                }
                return acknowledged;
            } finally {
                for (int i = acknowledged; i < batch.size(); i++) {
                    channel.basicNack(tag(batch.get(i)), false, true);
                }
            }
        }));
    }

    private void read(Channel channel, int limit, List<GetResponse> batch) throws IOException {
        for (int i = 0; i < limit; i++) {
            var item = channel.basicGet(RabbitTopology.DLQ, false);
            if (item == null) {
                return;
            }
            batch.add(item);
        }
    }

    private Failure describe(GetResponse item) {
        var headers = item.getProps().getHeaders();
        var reason = headers == null ? null : headers.get("x-first-death-reason");
        byte[] body = item.getBody();
        int length = Math.min(body.length, 4000);
        return new Failure(item.getProps().getMessageId(), item.getProps().getCorrelationId(),
                Objects.toString(reason, null), new String(body, 0, length, StandardCharsets.UTF_8),
                length < body.length, replayCount(item));
    }

    private long replayCount(GetResponse item) {
        var headers = item.getProps().getHeaders();
        var value = headers == null ? null : headers.get(TenderEventPublisher.REPLAY_COUNT);
        return value instanceof Number number ? Math.max(0, number.longValue()) : 0;
    }

    private long tag(GetResponse item) {
        return item.getEnvelope().getDeliveryTag();
    }
}
