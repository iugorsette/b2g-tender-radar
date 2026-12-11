package br.com.tenderradar.api;

import br.com.tenderradar.alerts.ProfilesService;
import br.com.tenderradar.domain.tenders.*;
import br.com.tenderradar.ingestion.TenderSourceClient;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Arrays;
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
                 @RequestParam(required = false) String municipality,
                 @RequestParam(required = false) String minValue, @RequestParam(required = false) String maxValue,
                 @RequestParam(required = false) TenderStatus status, @RequestParam(defaultValue = "0") int page,
                 @RequestParam(defaultValue = "12") int size,
                 @RequestParam(defaultValue = "recent") String sort) {
        if (page < 0 || size < 1 || size > 100 || (long) page * size > Integer.MAX_VALUE || q.length() > 200) {
            throw new IllegalArgumentException("Filtros ou paginação inválidos.");
        }
        var states = selections(uf == null ? null : uf.toUpperCase(Locale.ROOT));
        if (!ProfilesService.UFS.containsAll(states)) {
            throw new IllegalArgumentException("Informe siglas de UFs brasileiras.");
        }
        var municipalities = selections(municipality);
        if (municipalities.size() > 50 || municipalities.stream().anyMatch(code -> !code.matches("[0-9]{7}"))) {
            throw new IllegalArgumentException("Informe até 50 códigos IBGE de sete dígitos.");
        }
        var minimum = parseValue(minValue);
        var maximum = parseValue(maxValue);
        if (minimum != null && maximum != null && minimum.compareTo(maximum) > 0) {
            throw new IllegalArgumentException("O valor mínimo deve ser menor ou igual ao máximo.");
        }
        var direction = switch (sort) {
            case "recent" -> Sort.Direction.DESC;
            case "oldest" -> Sort.Direction.ASC;
            default -> throw new IllegalArgumentException("Ordenação inválida.");
        };
        var ordering = Sort.by(direction, "updatedAt").and(Sort.by("id"));
        var results = tenders.search(source, q.strip().toLowerCase(Locale.ROOT), states, municipalities,
                status, minimum, maximum,
                PageRequest.of(page, size, ordering));
        return new Results(results.getContent().stream().map(Summary::of).toList(), page,
                results.getTotalPages(), results.getTotalElements(), source);
    }

    private static List<String> selections(String param) {
        return param == null || param.isBlank() ? List.of()
                : Arrays.stream(param.split(",", -1)).map(String::strip).distinct().toList();
    }

    private static BigDecimal parseValue(String value) {
        if (value == null || value.isBlank()) return null;
        if (!value.matches("[0-9]{1,14}(\\.[0-9]{1,2})?")) {
            throw new IllegalArgumentException("Informe valores não negativos com até duas casas decimais.");
        }
        return new BigDecimal(value);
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
