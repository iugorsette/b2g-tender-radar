package br.com.tenderradar.api;

import br.com.tenderradar.alerts.AlertService;
import br.com.tenderradar.alerts.AlertStream;
import br.com.tenderradar.alerts.TenderAlert;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;

@RestController
@RequestMapping("/api/v1/alerts")
public class AlertsController {
    private final AlertService alerts;
    private final AlertStream stream;

    public AlertsController(AlertService alerts, AlertStream stream) {
        this.alerts = alerts;
        this.stream = stream;
    }

    @GetMapping
    List<TenderAlert.View> recent() {
        return alerts.recent();
    }

    @GetMapping(path = "/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    SseEmitter stream(HttpServletRequest request) {
        return stream.connect(request.getSession(false));
    }
}
