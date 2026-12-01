package br.com.tenderradar.ingestion;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.util.List;

/**
 * Ponto de extensão para a API pública de consultas do PNCP.
 * Uma implementação deve paginar as contratações por modalidade e janela de publicação,
 * consultar alterações posteriores à publicação e mapear a unidade compradora para IBGE e UF.
 */
@Component
@ConditionalOnProperty(name = "radar.ingestion.source", havingValue = "pncp")
public class PncpHttpTenderClient implements TenderSourceClient {
    @Override
    public List<TenderSnapshot> fetch() {
        throw new UnsupportedOperationException("Integração HTTP do PNCP pendente. Configure radar.ingestion.source=mock.");
    }
}
