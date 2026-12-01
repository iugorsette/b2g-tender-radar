package br.com.tenderradar.ingestion;

import org.springframework.boot.context.properties.ConfigurationProperties;

import java.net.URI;
import java.time.Duration;
import java.util.List;
import java.util.Locale;

@ConfigurationProperties("radar.pncp")
record PncpProperties(URI baseUrl, int lookbackDays, List<Integer> modalities, String uf, int pageSize, int maxPages,
                      Duration connectTimeout, Duration readTimeout) {
    PncpProperties {
        uf = uf == null ? "" : uf.strip().toUpperCase(Locale.ROOT);
        modalities = modalities == null ? List.of() : modalities.stream().distinct().toList();
        if (baseUrl == null || lookbackDays < 1 || lookbackDays > 30 || modalities.isEmpty()
                || modalities.stream().anyMatch(code -> code < 1)
                || (!uf.isEmpty() && !uf.matches("[A-Z]{2}"))
                || pageSize < 10 || pageSize > 50 || maxPages < 1 || maxPages > 20
                || connectTimeout == null || connectTimeout.isNegative() || connectTimeout.isZero()
                || readTimeout == null || readTimeout.isNegative() || readTimeout.isZero()) {
            throw new IllegalArgumentException("Configuração de coleta do PNCP inválida.");
        }
    }
}
