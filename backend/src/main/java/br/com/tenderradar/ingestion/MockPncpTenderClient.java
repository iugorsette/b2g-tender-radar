package br.com.tenderradar.ingestion;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import br.com.tenderradar.domain.tenders.TenderSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.util.List;
import java.util.stream.IntStream;

@Component
@ConditionalOnProperty(name = "radar.ingestion.source", havingValue = "mock")
public class MockPncpTenderClient implements TenderSourceClient {
    public enum Stage { ORIGINAL, AMENDED, SUSPENDED }

    private record Fixture(String ibge, String uf, String title, String description, long value) {}

    private static final List<Fixture> FIXTURES = List.of(
            new Fixture("3550308", "SP", "Aquisição de notebooks para a rede municipal",
                    "Fornecimento de 120 notebooks com garantia de 36 meses e assistência técnica.", 480_000),
            new Fixture("3304557", "RJ", "Manutenção de unidades de saúde",
                    "Manutenção preventiva e corretiva de equipamentos hospitalares.", 315_000),
            new Fixture("3106200", "MG", "Serviços de conectividade para escolas",
                    "Instalação de fibra óptica e fornecimento de internet para 24 escolas.", 195_000),
            new Fixture("4106902", "PR", "Compra de mobiliário escolar",
                    "Fornecimento de mesas, cadeiras e armários para salas de aula.", 122_000),
            new Fixture("2927408", "BA", "Serviços de engenharia para reforma de praça",
                    "Recuperação de pavimento, acessibilidade e iluminação pública.", 730_000),
            new Fixture("5208707", "GO", "Licenciamento de software de gestão",
                    "Licenças de software e treinamento para equipes administrativas.", 268_500),
            new Fixture("4314902", "RS", "Fornecimento de insumos hospitalares",
                    "Aquisição de luvas, máscaras e materiais de curativo.", 86_500),
            new Fixture("5300108", "DF", "Monitoramento de infraestrutura em nuvem",
                    "Serviço de observabilidade, suporte e análise de disponibilidade.", 562_000),
            new Fixture("2304400", "CE", "Implantação de captação de água pluvial",
                    "Obra de drenagem, cisternas e reaproveitamento de água.", 980_000),
            new Fixture("2611606", "PE", "Aquisição de equipamentos de laboratório",
                    "Fornecimento de microscópios e bancadas para laboratórios municipais.", 155_800),
            new Fixture("4205407", "SC", "Digitalização de acervo público",
                    "Classificação, indexação e digitalização de documentos administrativos.", 112_300),
            new Fixture("1501402", "PA", "Compra de veículos para transporte escolar",
                    "Ônibus com adaptação para transporte de estudantes com deficiência.", 1_220_000)
    );

    private final int count;
    private Stage stage;

    public MockPncpTenderClient(@Value("${radar.mock.count}") int count, @Value("${radar.mock.stage}") Stage stage) {
        if (count < 1 || count > 200) {
            throw new IllegalArgumentException("radar.mock.count deve estar entre 1 e 200.");
        }
        this.count = count;
        this.stage = stage;
    }

    synchronized void select(Stage requested) {
        stage = requested;
    }

    @Override
    public TenderSource source() {
        return TenderSource.MOCK;
    }

    @Override
    public synchronized Batch fetch() {
        return new Batch(IntStream.range(0, count).mapToObj(index -> snapshot(index, stage)).toList(), false, 0);
    }

    private TenderSnapshot snapshot(int index, Stage current) {
        Fixture fixture = FIXTURES.get(index % FIXTURES.size());
        int lot = index / FIXTURES.size() + 1;
        String title = fixture.title() + (lot > 1 ? " — lote " + lot : "");
        String description = fixture.description();
        long value = fixture.value();
        if (index == 0 && current != Stage.ORIGINAL) {
            description += "\nRetificação: entrega em até 45 dias e inclusão de 10 notebooks.";
            value += 40_000;
        }
        if (index == 0 && current == Stage.SUSPENDED) {
            description += "\nPregão suspenso para revisão do termo de referência.";
        }
        String modality = index % FIXTURES.size() == 4 || index % FIXTURES.size() == 8
                ? "CONCORRÊNCIA ELETRÔNICA" : "PREGÃO ELETRÔNICO";
        return new TenderSnapshot(fixture.ibge(), "%04d/2026".formatted(index + 1), modality, title,
                description, fixture.uf(), BigDecimal.valueOf(value), null);
    }
}
