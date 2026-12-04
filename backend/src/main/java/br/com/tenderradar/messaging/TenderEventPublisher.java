package br.com.tenderradar.messaging;

import br.com.tenderradar.domain.tenders.TenderContentHash;
import br.com.tenderradar.domain.tenders.TenderSnapshot;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageBuilderSupport;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

@Component
public class TenderEventPublisher {
    // RabbitMQ reserves x-* headers for broker metadata. Keep replay tracking in an application header.
    static final String REPLAY_COUNT = "radar-replay-count";
    private final RabbitTemplate rabbit;
    private final ObjectMapper json;
    private final TenderContentHash hash;

    public TenderEventPublisher(RabbitTemplate rabbit, ObjectMapper json, TenderContentHash hash) {
        this.rabbit = rabbit;
        this.json = json;
        this.hash = hash;
    }

    public void publishRaw(UUID correlationId, Instant observedAt, TenderSnapshot tender) {
        var event = new RawTenderPublishedEvent(UUID.randomUUID(), correlationId, hash.calculate(tender),
                observedAt, tender);
        send(RabbitTopology.RAW_ROUTE, message("RawTenderPublishedEvent", event.eventId().toString(),
                event.correlationId().toString(), serialize(event).getBytes(StandardCharsets.UTF_8)).build(), true);
    }

    void publishAmended(UUID eventId, String payload) {
        String correlationId = readAmended(payload).correlationId().toString();
        send(RabbitTopology.AMENDED_ROUTE, message("TenderAmendedEvent", eventId.toString(), correlationId,
                payload.getBytes(StandardCharsets.UTF_8)).build(), false);
    }

    void replayRaw(byte[] body, String eventId, String correlationId, long replayCount) {
        var replay = message("RawTenderPublishedEvent", eventId, correlationId, body)
                .setHeader(REPLAY_COUNT, replayCount).build();
        send(RabbitTopology.RAW_ROUTE, replay, true);
    }

    String serialize(Object event) {
        try {
            return json.writeValueAsString(event);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Falha ao serializar o evento.", e);
        }
    }

    private TenderAmendedEvent readAmended(String payload) {
        try {
            return json.readValue(payload, TenderAmendedEvent.class);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Evento da outbox inválido.", e);
        }
    }

    private MessageBuilderSupport<Message> message(String type, String eventId, String correlationId, byte[] body) {
        return MessageBuilder.withBody(body).setContentType("application/json")
                .setContentEncoding("UTF-8").setDeliveryMode(MessageDeliveryMode.PERSISTENT)
                .setType(type).setMessageId(eventId).setCorrelationId(correlationId);
    }

    private void send(String route, Message message, boolean requireRoute) {
        var confirmation = new CorrelationData();
        rabbit.send(RabbitTopology.EXCHANGE, route, message, confirmation);
        try {
            var result = confirmation.getFuture().get(5, TimeUnit.SECONDS);
            if (!result.isAck() || (requireRoute && confirmation.getReturned() != null)) {
                throw new AmqpException("O RabbitMQ não confirmou a publicação em " + route);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AmqpException("Publicação interrompida.", e);
        } catch (ExecutionException | TimeoutException e) {
            throw new AmqpException("Falha aguardando confirmação do RabbitMQ.", e);
        }
    }
}
