package br.com.tenderradar.messaging;

import org.springframework.amqp.core.*;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class RabbitTopology {
    public static final String EXCHANGE = "radar.tenders";
    public static final String RAW_ROUTE = "tender.raw.published";
    public static final String RAW_QUEUE = "radar.tenders.raw";
    public static final String AMENDED_ROUTE = "tender.amended";
    public static final String DEAD_EXCHANGE = "radar.tenders.dead";
    public static final String DLQ = "radar.tenders.raw.dlq";

    @Bean
    Declarables tenderTopology() {
        TopicExchange events = new TopicExchange(EXCHANGE);
        DirectExchange dead = new DirectExchange(DEAD_EXCHANGE);
        Queue raw = QueueBuilder.durable(RAW_QUEUE)
                .deadLetterExchange(DEAD_EXCHANGE).deadLetterRoutingKey(DLQ).build();
        Queue dlq = QueueBuilder.durable(DLQ).build();
        return new Declarables(events, dead, raw, dlq,
                BindingBuilder.bind(raw).to(events).with(RAW_ROUTE),
                BindingBuilder.bind(dlq).to(dead).with(DLQ));
    }
}
