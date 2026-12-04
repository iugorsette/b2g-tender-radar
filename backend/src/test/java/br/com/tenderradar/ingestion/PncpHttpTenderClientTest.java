package br.com.tenderradar.ingestion;

import br.com.tenderradar.domain.tenders.TenderSource;
import br.com.tenderradar.domain.tenders.TenderStatus;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.queryParam;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;

class PncpHttpTenderClientTest {
    private static final String BASE = "https://pncp.gov.br/api/consulta";
    private final RestClient.Builder builder = RestClient.builder().baseUrl(BASE);
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
    private final PncpProperties properties = new PncpProperties(URI.create(BASE), 3, List.of(6), "es", 10, 2,
            Duration.ofSeconds(5), Duration.ofSeconds(30));
    private final PncpHttpTenderClient client = new PncpHttpTenderClient(builder.build(), properties,
            Clock.fixed(Instant.parse("2026-12-01T01:00:00Z"), ZoneId.of("America/Sao_Paulo")));

    @Test
    void importsRequestedPageOfOneBrasiliaDay() {
        assertThat(client.today()).isEqualTo(LocalDate.of(2026, 11, 30));
        expectPage(3).andRespond(withSuccess(page(4, 685, 2), MediaType.APPLICATION_JSON));

        var result = client.fetchPage(client.today(), 6, 3);
        assertThat(result.totalPages()).isEqualTo(4);
        assertThat(result.skipped()).isZero();
        assertThat(result.snapshots()).singleElement().satisfies(tender -> {
            assertThat(tender.source()).isEqualTo(TenderSource.PNCP);
            assertThat(tender.canonicalKey()).isEqualTo("PNCP:00838653000106-1-000685/2026");
            assertThat(tender.sourceUrl()).isEqualTo("https://pncp.gov.br/app/editais/00838653000106/2026/685");
            assertThat(tender.publisher()).isEqualTo("Órgão de exemplo");
            assertThat(tender.sourceStatus()).isEqualTo("Revogada");
            assertThat(tender.estimatedValue()).isEqualByComparingTo(new BigDecimal("14500.13"));
            assertThat(TenderStatus.forSnapshot(tender, false)).isEqualTo(TenderStatus.SUSPENDED);
        });
        server.verify();
    }

    @Test
    void keepsPageRequestsIndependentIfALaterPageFails() {
        expectPage(1).andRespond(withSuccess(page(2, 684, 1), MediaType.APPLICATION_JSON));
        expectPage(2).andRespond(withServerError());

        var result = client.fetchPage(client.today(), 6, 1);
        assertThat(result.snapshots()).singleElement()
                .satisfies(tender -> assertThat(TenderStatus.forSnapshot(tender, false)).isEqualTo(TenderStatus.PUBLISHED));
        assertThatThrownBy(() -> client.fetchPage(client.today(), 6, 2))
                .isInstanceOf(TenderSourceClient.UpstreamUnavailable.class);
        server.verify();
    }

    @Test
    void distinguishesAnEmptyPageFromAnUnavailableSource() {
        expectPage(1).andRespond(withNoContent());
        expectPage(1).andRespond(withServerError());

        assertThat(client.fetchPage(client.today(), 6, 1).totalPages()).isZero();
        assertThatThrownBy(() -> client.fetchPage(client.today(), 6, 1))
                .isInstanceOf(TenderSourceClient.UpstreamUnavailable.class);
        server.verify();
    }

    private org.springframework.test.web.client.ResponseActions expectPage(int page) {
        return server.expect(requestTo(org.hamcrest.Matchers.startsWith(BASE + "/v1/contratacoes/atualizacao?")))
                .andExpect(queryParam("dataInicial", "20261130"))
                .andExpect(queryParam("dataFinal", "20261130"))
                .andExpect(queryParam("codigoModalidadeContratacao", "6"))
                .andExpect(queryParam("uf", "ES"))
                .andExpect(queryParam("tamanhoPagina", "10"))
                .andExpect(queryParam("pagina", String.valueOf(page)));
    }

    private String page(int total, int sequential, int status) {
        return """
                {
                  "totalPaginas": %d,
                  "data": [{
                    "numeroControlePNCP": "00838653000106-1-%06d/2026",
                    "processo": "Processo: 77/2026",
                    "objetoCompra": "Compra de equipamentos com cláusulas de suspensão contratual.",
                    "modalidadeNome": "Pregão - Eletrônico",
                    "valorTotalEstimado": 14500.125,
                    "situacaoCompraId": %d,
                    "orgaoEntidade": {"razaoSocial": "Órgão de exemplo"},
                    "unidadeOrgao": {"codigoIbge": "3204559", "ufSigla": "ES"}
                  }]
                }
                """.formatted(total, sequential, status);
    }
}
