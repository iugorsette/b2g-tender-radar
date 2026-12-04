package br.com.tenderradar.ingestion;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import br.com.tenderradar.domain.tenders.TenderSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.http.HttpClient;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Objects;

@Component
@ConditionalOnProperty(name = "radar.ingestion.source", havingValue = "pncp", matchIfMissing = true)
@EnableConfigurationProperties(PncpProperties.class)
public class PncpHttpTenderClient implements TenderSourceClient {
    private static final Logger log = LoggerFactory.getLogger(PncpHttpTenderClient.class);
    private static final ZoneId BRASILIA = ZoneId.of("America/Sao_Paulo");
    private static final DateTimeFormatter DATE = DateTimeFormatter.BASIC_ISO_DATE;

    private final RestClient client;
    private final PncpProperties settings;
    private final Clock clock;

    @Autowired
    public PncpHttpTenderClient(RestClient.Builder builder, PncpProperties settings) {
        this(buildClient(builder, settings), settings, Clock.system(BRASILIA));
    }

    PncpHttpTenderClient(RestClient client, PncpProperties settings, Clock clock) {
        this.client = client;
        this.settings = settings;
        this.clock = clock;
    }

    @Override
    public TenderSource source() {
        return TenderSource.PNCP;
    }

    LocalDate today() {
        return LocalDate.now(clock);
    }

    record TenderPage(List<TenderSnapshot> snapshots, long totalPages, int skipped) {}

    TenderPage fetchPage(LocalDate day, int modality, long page) {
        var response = requestPage(day, modality, page);
        var snapshots = new LinkedHashMap<String, TenderSnapshot>();
        int skipped = 0;
        for (Purchase purchase : response.data()) {
            try {
                TenderSnapshot tender = Objects.requireNonNull(purchase).toSnapshot();
                snapshots.put(tender.sourceId(), tender);
            } catch (IllegalArgumentException | ArithmeticException | NullPointerException e) {
                skipped++;
                log.debug("Registro PNCP descartado.", e);
            }
        }
        return new TenderPage(List.copyOf(snapshots.values()), response.totalPaginas(), skipped);
    }

    private Page requestPage(LocalDate day, int modality, long page) {
        try {
            var response = client.get().uri(uri -> {
                uri.path("/v1/contratacoes/atualizacao")
                        .queryParam("dataInicial", DATE.format(day))
                        .queryParam("dataFinal", DATE.format(day))
                        .queryParam("codigoModalidadeContratacao", modality)
                        .queryParam("pagina", page)
                        .queryParam("tamanhoPagina", settings.pageSize());
                if (!settings.uf().isEmpty()) {
                    uri.queryParam("uf", settings.uf());
                }
                return uri.build();
            }).accept(MediaType.APPLICATION_JSON).retrieve().toEntity(Page.class);
            if (response.getStatusCode().value() == 204) {
                return new Page(List.of(), 0L);
            }

            Page body = response.getBody();
            if (body == null || body.data() == null || body.totalPaginas() == null || body.totalPaginas() < 0
                    || (body.totalPaginas() == 0 && !body.data().isEmpty())
                    || (page <= body.totalPaginas() && body.data().isEmpty())) {
                throw new UpstreamUnavailable("O PNCP retornou uma resposta de paginação inválida.");
            }
            return body;
        } catch (RestClientException e) {
            throw new UpstreamUnavailable("O PNCP não respondeu à coleta. Tente novamente em instantes.", e);
        }
    }

    private static RestClient buildClient(RestClient.Builder builder, PncpProperties settings) {
        var http = HttpClient.newBuilder().connectTimeout(settings.connectTimeout()).build();
        var factory = new JdkClientHttpRequestFactory(http);
        factory.setReadTimeout(settings.readTimeout());
        return builder.baseUrl(settings.baseUrl().toString()).requestFactory(factory).build();
    }

    private record Page(List<Purchase> data, Long totalPaginas) {}
    private record Agency(String razaoSocial) {}
    private record Unit(String codigoIbge, String ufSigla) {}

    private record Purchase(
            String numeroControlePNCP, String processo, String numeroCompra, String objetoCompra, String modalidadeNome,
            BigDecimal valorTotalEstimado, Integer situacaoCompraId, String situacaoCompraNome,
            Agency orgaoEntidade, Unit unidadeOrgao
    ) {
        TenderSnapshot toSnapshot() {
            String officialUrl = TenderSnapshot.sourceUrlForPncp(numeroControlePNCP);
            String description = Objects.requireNonNull(objetoCompra).strip();
            String compact = description.replaceAll("\\s+", " ");
            String title = compact.codePointCount(0, compact.length()) > 140
                    ? compact.substring(0, compact.offsetByCodePoints(0, 139)).stripTrailing() + "…" : compact;
            String process = firstNonBlank(processo, numeroCompra, numeroControlePNCP);
            BigDecimal value = valorTotalEstimado != null && valorTotalEstimado.signum() >= 0
                    ? valorTotalEstimado.setScale(2, RoundingMode.HALF_UP) : null;
            return new TenderSnapshot(unidadeOrgao.codigoIbge(), process, modalidadeNome, title, description,
                    unidadeOrgao.ufSigla(), value, officialUrl, TenderSource.PNCP, numeroControlePNCP,
                    orgaoEntidade == null ? null : orgaoEntidade.razaoSocial(), officialStatus());
        }

        private String officialStatus() {
            return switch (situacaoCompraId) {
                case 1 -> "Divulgada no PNCP";
                case 2 -> "Revogada";
                case 3 -> "Anulada";
                case 4 -> "Suspensa";
                case null, default -> situacaoCompraNome;
            };
        }

        private static String firstNonBlank(String primary, String alternative, String fallback) {
            if (primary != null && !primary.isBlank()) {
                return primary;
            }
            return alternative != null && !alternative.isBlank() ? alternative : fallback;
        }
    }
}
