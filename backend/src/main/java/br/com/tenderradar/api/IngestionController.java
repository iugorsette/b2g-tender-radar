package br.com.tenderradar.api;

import br.com.tenderradar.ingestion.IngestionService;
import br.com.tenderradar.ingestion.MockPncpTenderClient;
import br.com.tenderradar.ingestion.PncpCollection;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/ingestion")
public class IngestionController {
    private final IngestionService ingestion;

    public IngestionController(IngestionService ingestion) {
        this.ingestion = ingestion;
    }

    @PostMapping("/trigger")
    @ResponseStatus(HttpStatus.ACCEPTED)
    IngestionService.TriggerResult trigger(@RequestParam(required = false) MockPncpTenderClient.Stage stage) {
        return ingestion.trigger(stage);
    }

    @GetMapping("/status")
    ResponseEntity<PncpCollection.Progress> status() {
        return ingestion.status().map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }
}
