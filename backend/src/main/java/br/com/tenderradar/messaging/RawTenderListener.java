package br.com.tenderradar.messaging;

import br.com.tenderradar.domain.tenders.TenderProcessor;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.stereotype.Component;

import java.io.IOException;

@Component
public class RawTenderListener {
    private final ObjectMapper json;
    private final TenderProcessor processor;

    public RawTenderListener(ObjectMapper json, TenderProcessor processor) {
        this.json = json;
        this.processor = processor;
    }

    @RabbitListener(queues = RabbitTopology.RAW_QUEUE)
    void consume(Message message) throws IOException {
        processor.process(json.readValue(message.getBody(), RawTenderPublishedEvent.class));
    }
}
