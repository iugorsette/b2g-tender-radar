package br.com.tenderradar.messaging;

import com.rabbitmq.client.Channel;
import com.rabbitmq.client.GetResponse;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.amqp.rabbit.support.DefaultMessagePropertiesConverter;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

@Service
public class DeadLetterService {
    public record Failure(String eventId, String correlationId, String reason, String preview, boolean truncated) {}

    private final RabbitTemplate rabbit;
    private final TenderEventPublisher publisher;
    private final DefaultMessagePropertiesConverter properties = new DefaultMessagePropertiesConverter();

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
                    publisher.replayRaw(message(item));
                    channel.basicAck(tag(item), false);
                    acknowledged++;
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
                Objects.toString(reason, null), new String(body, 0, length, StandardCharsets.UTF_8), length < body.length);
    }

    private Message message(GetResponse item) {
        return new Message(item.getBody(),
                properties.toMessageProperties(item.getProps(), item.getEnvelope(), "UTF-8"));
    }

    private long tag(GetResponse item) {
        return item.getEnvelope().getDeliveryTag();
    }
}
