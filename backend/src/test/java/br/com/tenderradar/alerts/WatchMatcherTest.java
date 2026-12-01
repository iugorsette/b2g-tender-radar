package br.com.tenderradar.alerts;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class WatchMatcherTest {
    @Test
    void matchesIgnoringAccentsWithAnyKeywordAndInclusiveRange() {
        assertThat(WatchMatcher.matches(profile(true, List.of("  CONEXÃO ", "notebooks"),
                List.of("sp"), "10000", "10000"), snapshot("10000"))).isTrue();
    }

    @Test
    void rejectsInactivityNonMatchingStateKeywordAndValue() {
        var tender = snapshot("10000");
        assertThat(WatchMatcher.matches(profile(false, List.of(), List.of(), null, null), tender)).isFalse();
        assertThat(WatchMatcher.matches(profile(true, List.of(), List.of("PR"), null, null), tender)).isFalse();
        assertThat(WatchMatcher.matches(profile(true, List.of("impressoras"), List.of(), null, null), tender)).isFalse();
        assertThat(WatchMatcher.matches(profile(true, List.of(), List.of(), null, "9999"), tender)).isFalse();
    }

    @Test
    void acceptsUnknownValueOnlyWithoutValueLimits() {
        assertThat(WatchMatcher.matches(profile(true, List.of(), List.of(), null, null), snapshot(null))).isTrue();
        assertThat(WatchMatcher.matches(profile(true, List.of(), List.of(), "0", null), snapshot(null))).isFalse();
    }

    private ProfilesService.Settings profile(boolean active, List<String> keywords, List<String> ufs,
                                             String min, String max) {
        return new ProfilesService.Settings("Tecnologia", active, keywords, ufs, amount(min), amount(max)).normalized();
    }

    private TenderSnapshot snapshot(String value) {
        return new TenderSnapshot("3550308", "12/2026", "pregão", "Conexão para escolas", "Fibra óptica",
                "SP", amount(value), null);
    }

    private BigDecimal amount(String value) {
        return value == null ? null : new BigDecimal(value);
    }
}
