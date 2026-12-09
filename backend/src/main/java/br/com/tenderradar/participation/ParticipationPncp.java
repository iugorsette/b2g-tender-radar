package br.com.tenderradar.participation;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import br.com.tenderradar.participation.Participation.Official;
import br.com.tenderradar.participation.Participation.OfficialItem;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.task.TaskExecutor;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.net.http.HttpClient;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

@Component
@ConditionalOnProperty(name = "radar.ingestion.source", havingValue = "pncp", matchIfMissing = true)
class ParticipationPncp {
    private static final Logger log = LoggerFactory.getLogger(ParticipationPncp.class);
    private static final ZoneId BRASILIA = ZoneId.of("America/Sao_Paulo");
    private static final int PAGE_SIZE = 100;
    private static final int MAX_PAGES = 15;
    private static final int MAX_REFRESHES = 3;

    private final ParticipationRepository repository;
    private final RestClient detailsClient;
    private final RestClient itemsClient;
    private final TaskExecutor executor;
    private final AtomicBoolean running = new AtomicBoolean();

    @Autowired
    ParticipationPncp(ParticipationRepository repository, RestClient.Builder builder,
                      @Qualifier("applicationTaskExecutor") TaskExecutor executor,
                      @Value("${radar.pncp.base-url:https://pncp.gov.br/api/consulta}") String detailBase,
                      @Value("${radar.pncp.items-base-url:https://pncp.gov.br/api/pncp}") String itemBase) {
        this(repository, executor, buildClient(builder.clone(), detailBase), buildClient(builder, itemBase));
    }

    ParticipationPncp(ParticipationRepository repository, TaskExecutor executor, RestClient detailsClient,
                      RestClient itemsClient) {
        this.repository = repository;
        this.executor = executor;
        this.detailsClient = detailsClient;
        this.itemsClient = itemsClient;
    }

    private static RestClient buildClient(RestClient.Builder builder, String baseUrl) {
        var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
        var factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(Duration.ofSeconds(12));
        return builder.baseUrl(baseUrl).requestFactory(factory).build();
    }

    @Scheduled(fixedDelay = 15000)
    void dispatch() {
        if (!running.compareAndSet(false, true)) {
            return;
        }
        try {
            executor.execute(() -> {
                try {
                    refresh();
                } catch (RuntimeException e) {
                    log.warn("Falha no processamento da atualização de editais acompanhados.", e);
                } finally {
                    running.set(false);
                }
            });
        } catch (RuntimeException e) {
            running.set(false);
            throw e;
        }
    }

    private void refresh() {
        for (int count = 0; count < MAX_REFRESHES; count++) {
            var candidate = repository.claim();
            if (candidate.isEmpty()) {
                return;
            }
            var refresh = candidate.orElseThrow();
            var result = fetch(refresh.sourceId(), refresh.previous());
            if (result.detailsRead() || result.itemsRead()) {
                repository.refreshed(refresh, result.official(), result.detailsRead(),
                        !result.detailsRead() || !result.itemsRead());
            } else {
                repository.failed(refresh);
            }
        }
    }

    record Result(Official official, boolean detailsRead, boolean itemsRead) {}
    private record PurchaseDetails(Instant opensAt, Instant closesAt, String status, boolean interrupted,
                                   String portalUrl) {}

    Result fetch(String sourceId, Official previous) {
        String reference = TenderSnapshot.sourceUrlForPncp(sourceId).split("/editais/", 2)[1];
        String[] parts = reference.split("/");
        String path = "/v1/orgaos/" + parts[0] + "/compras/" + parts[1] + "/" + parts[2];
        PurchaseDetails details = null;
        List<OfficialItem> catalog = null;
        try {
            details = purchase(path, sourceId);
        } catch (RestClientException | IllegalArgumentException | DateTimeException e) {
            log.warn("O PNCP não retornou o detalhe de {}: {}", sourceId, e.getMessage());
        }
        try {
            catalog = items(path);
        } catch (RestClientException | IllegalArgumentException e) {
            log.warn("O PNCP não retornou os itens de {}: {}", sourceId, e.getMessage());
        }

        boolean detailsRead = details != null;
        boolean itemsRead = catalog != null;
        if (!detailsRead && previous != null) {
            details = new PurchaseDetails(previous.opensAt(), previous.closesAt(), previous.status(),
                    previous.interrupted(), previous.portalUrl());
        }
        if (details == null) details = new PurchaseDetails(null, null, null, false, null);
        if (!itemsRead) catalog = previous == null ? List.of() : previous.items();
        var official = new Official(details.opensAt(), details.closesAt(), details.status(), details.interrupted(),
                details.portalUrl(), catalog, detailsRead || previous != null && previous.detailsKnown(),
                itemsRead || previous != null && previous.itemsKnown());
        return new Result(official, detailsRead, itemsRead);
    }

    private PurchaseDetails purchase(String path, String sourceId) {
        Purchase purchase = detailsClient.get().uri(path).retrieve().body(Purchase.class);
        if (purchase == null || !sourceId.equals(purchase.numeroControlePNCP())) {
            throw new IllegalArgumentException("O PNCP retornou uma contratação inválida.");
        }

        String status = switch (purchase.situacaoCompraId()) {
            case 1 -> "Divulgada no PNCP";
            case 2 -> "Revogada";
            case 3 -> "Anulada";
            case 4 -> "Suspensa";
            case null, default -> purchase.situacaoCompraNome();
        };
        boolean interrupted = Set.of("Revogada", "Anulada", "Suspensa").stream()
                .anyMatch(label -> label.equalsIgnoreCase(status));
        String portal = Participation.webLink(purchase.linkSistemaOrigem()) ? purchase.linkSistemaOrigem() : null;
        return new PurchaseDetails(date(purchase.dataAberturaProposta()), date(purchase.dataEncerramentoProposta()),
                status, interrupted, portal);
    }

    private List<OfficialItem> items(String path) {
        var items = new TreeMap<Integer, OfficialItem>();
        for (int page = 1; page <= MAX_PAGES; page++) {
            int currentPage = page;
            var response = itemsClient.get().uri(uri -> uri.path(path + "/itens").queryParam("pagina", currentPage)
                    .queryParam("tamanhoPagina", PAGE_SIZE).build()).retrieve().toEntity(PurchaseItem[].class);
            var body = response.getBody();
            if (response.getStatusCode().value() == 204) {
                return List.copyOf(items.values());
            }
            if (body == null) {
                throw new IllegalArgumentException("O PNCP retornou uma página de itens inválida.");
            }
            int previousSize = items.size();
            for (PurchaseItem item : body) {
                if (item == null || item.numeroItem() == null || item.numeroItem() <= 0
                        || item.descricao() == null || item.descricao().isBlank()) {
                    throw new IllegalArgumentException("O PNCP retornou um item inválido.");
                }
                items.put(item.numeroItem(), new OfficialItem(item.numeroItem(), item.descricao()));
            }
            if (body.length < PAGE_SIZE) {
                return List.copyOf(items.values());
            }
            if (previousSize == items.size()) {
                throw new IllegalArgumentException("O PNCP repetiu uma página de itens.");
            }
        }
        return List.copyOf(items.values());
    }

    private static Instant date(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return OffsetDateTime.parse(value).toInstant();
        } catch (java.time.format.DateTimeParseException e) {
            return LocalDateTime.parse(value).atZone(BRASILIA).toInstant();
        }
    }

    private record Purchase(String numeroControlePNCP, String dataAberturaProposta, String dataEncerramentoProposta,
                            Integer situacaoCompraId, String situacaoCompraNome, String linkSistemaOrigem) {}
    private record PurchaseItem(Integer numeroItem, String descricao) {}
}
