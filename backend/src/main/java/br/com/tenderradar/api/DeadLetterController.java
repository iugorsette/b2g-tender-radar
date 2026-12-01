package br.com.tenderradar.api;

import br.com.tenderradar.messaging.DeadLetterService;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/v1/ops/dlq")
public class DeadLetterController {
    public record ReplayResult(int reprocessed) {}

    private final DeadLetterService deadLetters;

    public DeadLetterController(DeadLetterService deadLetters) {
        this.deadLetters = deadLetters;
    }

    @GetMapping
    List<DeadLetterService.Failure> list(@RequestParam(defaultValue = "20") int limit) {
        return deadLetters.list(validateLimit(limit));
    }

    @PostMapping("/reprocess")
    ReplayResult replay(@RequestParam(defaultValue = "1") int limit) {
        return new ReplayResult(deadLetters.replay(validateLimit(limit)));
    }

    private int validateLimit(int limit) {
        if (limit < 1 || limit > 100) {
            throw new IllegalArgumentException("O limite deve estar entre 1 e 100.");
        }
        return limit;
    }
}
