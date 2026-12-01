package br.com.tenderradar.api;

import br.com.tenderradar.ingestion.IngestionService;
import br.com.tenderradar.ingestion.MockPncpTenderClient;
import org.springframework.http.HttpStatus;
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
    IngestionService.Result trigger(@RequestParam(required = false) MockPncpTenderClient.Stage stage) {
        return ingestion.trigger(stage);
    }
}
