package br.com.tenderradar.messaging;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.amqp.AmqpException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageBuilder;
import org.springframework.amqp.core.MessageDeliveryMode;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

@Component
public class TenderEventPublisher {
    private final RabbitTemplate rabbit;
    private final ObjectMapper json;

    public TenderEventPublisher(RabbitTemplate rabbit, ObjectMapper json) {
        this.rabbit = rabbit;
        this.json = json;
    }

    public void publishRaw(RawTenderPublishedEvent event) {
        send(RabbitTopology.RAW_ROUTE, "RawTenderPublishedEvent", event.eventId().toString(),
                event.correlationId().toString(), serialize(event).getBytes(StandardCharsets.UTF_8), true);
    }

    void publishAmended(UUID eventId, String payload) {
        String correlationId = readAmended(payload).correlationId().toString();
        send(RabbitTopology.AMENDED_ROUTE, "TenderAmendedEvent", eventId.toString(), correlationId,
                payload.getBytes(StandardCharsets.UTF_8), false);
    }

    void replayRaw(Message message) {
        var properties = message.getMessageProperties();
        send(RabbitTopology.RAW_ROUTE, "RawTenderPublishedEvent", properties.getMessageId(),
                properties.getCorrelationId(), message.getBody(), true);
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

    private void send(String route, String type, String eventId, String correlationId, byte[] body,
                      boolean requireRoute) {
        var message = MessageBuilder.withBody(body).setContentType("application/json")
                .setContentEncoding("UTF-8").setDeliveryMode(MessageDeliveryMode.PERSISTENT)
                .setType(type).setMessageId(eventId).setCorrelationId(correlationId).build();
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
