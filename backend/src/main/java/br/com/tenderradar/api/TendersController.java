package br.com.tenderradar.api;

import br.com.tenderradar.alerts.ProfilesService;
import br.com.tenderradar.domain.tenders.*;
import br.com.tenderradar.ingestion.TenderSourceClient;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/tenders")
public class TendersController {
    public record Summary(UUID id, String canonicalKey, TenderStatus status, int revision,
                          Instant updatedAt, TenderSnapshot snapshot) {
        static Summary of(Tender tender) {
            return new Summary(tender.id(), tender.canonicalKey(), tender.status(), tender.revision(),
                    tender.updatedAt(), tender.snapshot());
        }
    }

    public record Version(int revision, TenderStatus status, String contentHash,
                          Instant createdAt, TenderSnapshot snapshot) {
        static Version of(TenderVersion version) {
            return new Version(version.revision(), version.status(), version.contentHash(),
                    version.createdAt(), version.snapshot());
        }
    }

    public record Results(List<Summary> items, int page, int totalPages, long totalItems, TenderSource source) {}
    public record Details(Summary tender, List<Version> versions) {}

    private final TenderRepository tenders;
    private final TenderVersionRepository versions;
    private final TenderSource source;

    public TendersController(TenderRepository tenders, TenderVersionRepository versions, TenderSourceClient client) {
        this.tenders = tenders;
        this.versions = versions;
        source = client.source();
    }

    @GetMapping
    Results list(@RequestParam(defaultValue = "") String q, @RequestParam(required = false) String uf,
                 @RequestParam(required = false) TenderStatus status, @RequestParam(defaultValue = "0") int page,
                 @RequestParam(defaultValue = "12") int size,
                 @RequestParam(defaultValue = "recent") String sort) {
        String state = uf == null || uf.isBlank() ? null : uf.strip().toUpperCase(Locale.ROOT);
        if (page < 0 || size < 1 || size > 100 || (long) page * size > Integer.MAX_VALUE || q.length() > 200
                || (state != null && !ProfilesService.UFS.contains(state))) {
            throw new IllegalArgumentException("Filtros ou paginação inválidos.");
        }
        var direction = switch (sort) {
            case "recent" -> Sort.Direction.DESC;
            case "oldest" -> Sort.Direction.ASC;
            default -> throw new IllegalArgumentException("Ordenação inválida.");
        };
        var ordering = Sort.by(direction, "updatedAt").and(Sort.by("id"));
        var results = tenders.search(source, q.strip().toLowerCase(Locale.ROOT), state, status,
                PageRequest.of(page, size, ordering));
        return new Results(results.getContent().stream().map(Summary::of).toList(), page,
                results.getTotalPages(), results.getTotalElements(), source);
    }

    @GetMapping("/{id}")
    Details details(@PathVariable UUID id) {
        // As versões são imutáveis. Limitar ao número da revisão lida mantém a resposta coerente
        // mesmo que uma atualização seja confirmada entre as duas consultas.
        var tender = tenders.findById(id).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Edital não encontrado."));
        var history = versions.findByTenderIdOrderByRevisionDesc(id).stream()
                .filter(version -> version.revision() <= tender.revision()).map(Version::of).toList();
        return new Details(Summary.of(tender), history);
    }
}
