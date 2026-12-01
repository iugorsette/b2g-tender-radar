package br.com.tenderradar.domain.tenders;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

@Component
public class TenderContentHash {
    private final ObjectMapper json;

    public TenderContentHash(ObjectMapper json) {
        this.json = json;
    }

    public String calculate(TenderSnapshot snapshot) {
        // A sequência explícita torna o hash independente da ordem de propriedades configurada no Jackson.
        Object[] fields = {snapshot.ibgeCode(), snapshot.processNumber(), snapshot.modality(), snapshot.title(),
                snapshot.description(), snapshot.uf(), snapshot.estimatedValue(), snapshot.sourceUrl()};
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(fields)));
        } catch (NoSuchAlgorithmException | JsonProcessingException e) {
            throw new IllegalStateException("Falha ao calcular o hash do edital.", e);
        }
    }
}
