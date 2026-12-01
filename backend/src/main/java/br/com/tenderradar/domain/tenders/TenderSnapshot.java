package br.com.tenderradar.domain.tenders;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Locale;
import java.util.Objects;

public record TenderSnapshot(
        String ibgeCode, String processNumber, String modality, String title, String description,
        String uf, BigDecimal estimatedValue, String sourceUrl
) {
    public TenderSnapshot {
        ibgeCode = required(ibgeCode, 7);
        processNumber = required(processNumber, 120).toUpperCase(Locale.ROOT);
        modality = required(modality, 80).toUpperCase(Locale.ROOT);
        title = required(title, 300);
        description = required(description, 100_000).replace("\r\n", "\n");
        uf = required(uf, 2).toUpperCase(Locale.ROOT);
        if (!ibgeCode.matches("[0-9]{7}") || !uf.matches("[A-Z]{2}")
                || processNumber.contains(":") || modality.contains(":")) {
            throw new IllegalArgumentException("Identificação do edital inválida.");
        }
        if (estimatedValue != null) {
            estimatedValue = estimatedValue.setScale(2, RoundingMode.UNNECESSARY);
            if (estimatedValue.signum() < 0 || estimatedValue.precision() > 16) {
                throw new IllegalArgumentException("Valor estimado inválido.");
            }
        }
        sourceUrl = sourceUrl == null || sourceUrl.isBlank() ? null : required(sourceUrl, 2048);
        if (sourceUrl != null && !sourceUrl.matches("https?://[^\\s]+")) {
            throw new IllegalArgumentException("A URL de origem deve usar HTTP ou HTTPS.");
        }
    }

    public String canonicalKey() {
        return String.join(":", ibgeCode, processNumber, modality);
    }

    private static String required(String input, int size) {
        String value = Objects.requireNonNull(input).strip();
        if (value.isEmpty() || value.length() > size) {
            throw new IllegalArgumentException("Campo do edital vazio ou acima do tamanho permitido.");
        }
        return value;
    }
}
