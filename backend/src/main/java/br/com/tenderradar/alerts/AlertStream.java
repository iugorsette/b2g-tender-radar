package br.com.tenderradar.alerts;

import br.com.tenderradar.domain.tenders.TenderSource;
import br.com.tenderradar.ingestion.TenderSourceClient;
import jakarta.servlet.http.HttpSession;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

@Component
public class AlertStream {
    private static final Logger log = LoggerFactory.getLogger(AlertStream.class);
    private final Map<SseEmitter, HttpSession> emitters = new ConcurrentHashMap<>();
    private final TenderSource source;

    public AlertStream(TenderSourceClient client) {
        source = client.source();
    }

    public SseEmitter connect(HttpSession session) {
        var emitter = new SseEmitter(0L);
        emitter.onCompletion(() -> emitters.remove(emitter));
        emitter.onTimeout(() -> emitters.remove(emitter));
        emitter.onError(error -> removeFailedConnection(emitter, error));
        send(emitter, SseEmitter.event().comment("conectado").reconnectTime(3000));
        emitters.put(emitter, session);
        return emitter;
    }

    @TransactionalEventListener
    void publish(TenderAlert.View alert) {
        if (alert.source() != source) {
            return;
        }
        broadcast(() -> SseEmitter.event().name("tender-alert").id(alert.id().toString()).data(alert));
    }

    @Scheduled(fixedRate = 15000)
    void heartbeat() {
        broadcast(() -> SseEmitter.event().comment("heartbeat"));
    }

    private void broadcast(Supplier<SseEmitter.SseEventBuilder> event) {
        emitters.forEach((emitter, session) -> {
            try {
                // The Servlet API rejects access to an invalidated session.
                session.getCreationTime();
            } catch (IllegalStateException expired) {
                emitters.remove(emitter);
                emitter.complete();
                return;
            }
            send(emitter, event.get());
        });
    }

    private void send(SseEmitter emitter, SseEmitter.SseEventBuilder event) {
        try {
            emitter.send(event);
        } catch (IOException error) {
            // The servlet container completes the request after a write failure.
            removeFailedConnection(emitter, error);
        } catch (IllegalStateException error) {
            removeFailedConnection(emitter, error);
            emitter.completeWithError(error);
        }
    }

    private void removeFailedConnection(SseEmitter emitter, Throwable error) {
        if (emitters.remove(emitter) != null) {
            if (error instanceof IOException) {
                log.debug("Conexão SSE encerrada durante o envio: {}", error.toString());
            } else {
                log.warn("Falha na conexão SSE de alertas", error);
            }
        }
    }
}
