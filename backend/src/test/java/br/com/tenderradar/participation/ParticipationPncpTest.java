package br.com.tenderradar.participation;

import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class ParticipationPncpTest {
    private static final String BASE = "https://pncp.gov.br/api/pncp";
    private static final String DETAIL = "https://pncp.gov.br/api/consulta/v1/orgaos/00838653000106/compras/2026/685";
    private static final String PURCHASE = BASE + "/v1/orgaos/00838653000106/compras/2026/685";
    private static final String ID = "00838653000106-1-000685/2026";

    @Test
    void readsDatesStatusPortalAndItemsFromOfficialApi() {
        var builder = RestClient.builder().baseUrl(BASE);
        var detailBuilder = RestClient.builder().baseUrl("https://pncp.gov.br/api/consulta");
        var server = MockRestServiceServer.bindTo(builder).build();
        var detailServer = MockRestServiceServer.bindTo(detailBuilder).build();
        var client = new ParticipationPncp(null, Runnable::run, detailBuilder.build(), builder.build());
        detailServer.expect(requestTo(DETAIL)).andRespond(withSuccess("""
                {"numeroControlePNCP":"00838653000106-1-000685/2026",
                 "dataAberturaProposta":"2026-12-08T09:00:00",
                 "dataEncerramentoProposta":"2026-12-10T14:00:00-03:00",
                 "situacaoCompraId":4,
                 "linkSistemaOrigem":"https://example.com/disputa"}
                """, MediaType.APPLICATION_JSON));
        server.expect(requestTo(PURCHASE + "/itens?pagina=1&tamanhoPagina=100"))
                .andRespond(withSuccess("""
                        [{ "numeroItem": 2, "descricao": "Cadeira" },
                         { "numeroItem": 1, "descricao": "Mesa" }]
                        """, MediaType.APPLICATION_JSON));

        var result = client.fetch(ID, null);
        assertThat(result.detailsRead()).isTrue();
        assertThat(result.itemsRead()).isTrue();
        var official = result.official();

        assertThat(official.opensAt()).isEqualTo(Instant.parse("2026-12-08T12:00:00Z"));
        assertThat(official.closesAt()).isEqualTo(Instant.parse("2026-12-10T17:00:00Z"));
        assertThat(official.status()).isEqualTo("Suspensa");
        assertThat(official.interrupted()).isTrue();
        assertThat(official.portalUrl()).isEqualTo("https://example.com/disputa");
        assertThat(official.items()).extracting(Participation.OfficialItem::number).containsExactly(1, 2);
        server.verify();
        detailServer.verify();
    }

    @Test
    void updatesItemsWhenDetailsFailWithoutLosingTheLastKnownDeadline() {
        var itemBuilder = RestClient.builder().baseUrl(BASE);
        var detailBuilder = RestClient.builder().baseUrl("https://pncp.gov.br/api/consulta");
        var items = MockRestServiceServer.bindTo(itemBuilder).build();
        var details = MockRestServiceServer.bindTo(detailBuilder).build();
        var client = new ParticipationPncp(null, Runnable::run, detailBuilder.build(), itemBuilder.build());
        details.expect(requestTo(DETAIL)).andRespond(withServerError());
        items.expect(requestTo(PURCHASE + "/itens?pagina=1&tamanhoPagina=100"))
                .andRespond(withSuccess("""
                        [{"numeroItem": 1, "descricao": "Mesa retificada"}]
                        """, MediaType.APPLICATION_JSON));
        Instant deadline = Instant.parse("2026-12-10T17:00:00Z");
        var previous = new Participation.Official(null, deadline, "Suspensa", true, null,
                List.of(new Participation.OfficialItem(1, "Mesa")), true, true);

        var result = client.fetch(ID, previous);

        assertThat(result.detailsRead()).isFalse();
        assertThat(result.itemsRead()).isTrue();
        assertThat(result.official().closesAt()).isEqualTo(deadline);
        assertThat(result.official().interrupted()).isTrue();
        assertThat(result.official().changedFrom(previous)).isTrue();
        assertThat(result.official().items()).extracting(Participation.OfficialItem::description)
                .containsExactly("Mesa retificada");
        details.verify();
        items.verify();
    }
}
