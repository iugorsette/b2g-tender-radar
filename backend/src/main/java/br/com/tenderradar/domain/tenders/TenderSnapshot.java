package br.com.tenderradar.domain.tenders;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Locale;
import java.util.Objects;

public record TenderSnapshot(
        String ibgeCode, String processNumber, String modality, String title, String description,
        String uf, BigDecimal estimatedValue, String sourceUrl,
        TenderSource source, String sourceId, String publisher, String sourceStatus
) {
    public TenderSnapshot(String ibgeCode, String processNumber, String modality, String title, String description,
                          String uf, BigDecimal estimatedValue, String sourceUrl) {
        this(ibgeCode, processNumber, modality, title, description, uf, estimatedValue, sourceUrl,
                TenderSource.MOCK, null, null, null);
    }

    public TenderSnapshot {
        source = source == null ? TenderSource.MOCK : source;
        ibgeCode = required(ibgeCode, 7);
        processNumber = required(processNumber, 120).toUpperCase(Locale.ROOT);
        modality = required(modality, 80).toUpperCase(Locale.ROOT);
        title = required(title, 300);
        description = required(description, 100_000).replace("\r\n", "\n");
        uf = required(uf, 2).toUpperCase(Locale.ROOT);
        if (!ibgeCode.matches("[0-9]{7}") || !uf.matches("[A-Z]{2}")
                || (source == TenderSource.MOCK && (processNumber.contains(":") || modality.contains(":")))) {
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
        if (source == TenderSource.PNCP) {
            sourceId = required(sourceId, 40);
            if (!sourceUrlForPncp(sourceId).equals(sourceUrl)) {
                throw new IllegalArgumentException("A URL oficial do PNCP deve corresponder ao número de controle.");
            }
        }
        publisher = optional(publisher, 500);
        sourceStatus = optional(sourceStatus, 120);
    }

    public String canonicalKey() {
        return source == TenderSource.PNCP ? "PNCP:" + sourceId : String.join(":", ibgeCode, processNumber, modality);
    }

    public static String sourceUrlForPncp(String id) {
        if (id == null || !id.matches("[0-9]{14}-1-[0-9]{1,9}/[0-9]{4}")) {
            throw new IllegalArgumentException("Número de controle PNCP inválido.");
        }
        long sequential = Long.parseLong(id.substring(17, id.indexOf('/')));
        if (sequential == 0) {
            throw new IllegalArgumentException("Sequencial PNCP inválido.");
        }
        return "https://pncp.gov.br/app/editais/" + id.substring(0, 14) + "/" +
                id.substring(id.indexOf('/') + 1) + "/" + sequential;
    }

    private static String optional(String input, int size) {
        return input == null || input.isBlank() ? null : required(input, size);
    }

    private static String required(String input, int size) {
        String value = Objects.requireNonNull(input).strip();
        if (value.isEmpty() || value.length() > size) {
            throw new IllegalArgumentException("Campo do edital vazio ou acima do tamanho permitido.");
        }
        return value;
    }
}
