package br.com.tenderradar.domain.tenders;

import java.text.Normalizer;
import java.util.Locale;
import java.util.regex.Pattern;

public enum TenderStatus {
    PUBLISHED, AMENDED, SUSPENDED;

    private static final Pattern INTERRUPTION = Pattern.compile(
            "\\b(suspens[oa]s?|suspensao|revogad[oa]s?|revogacao|suspender|revogar)\\b");

    public static TenderStatus forSnapshot(TenderSnapshot snapshot, boolean amendment) {
        if (snapshot.source() == TenderSource.PNCP) {
            String official = snapshot.sourceStatus() == null ? "" : normalize(snapshot.sourceStatus());
            if (INTERRUPTION.matcher(official).find() || official.equals("anulada")) {
                return SUSPENDED;
            }
        } else if (INTERRUPTION.matcher(normalize(snapshot.title() + " " + snapshot.description())).find()) {
            return SUSPENDED;
        }
        return amendment ? AMENDED : PUBLISHED;
    }

    public static String normalize(String value) {
        return Normalizer.normalize(value, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "").toLowerCase(Locale.ROOT);
    }
}
