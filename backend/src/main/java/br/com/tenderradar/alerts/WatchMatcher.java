package br.com.tenderradar.alerts;

import br.com.tenderradar.domain.tenders.TenderSnapshot;
import br.com.tenderradar.domain.tenders.TenderStatus;

final class WatchMatcher {
    private WatchMatcher() {}

    static boolean matches(ProfilesService.Settings profile, TenderSnapshot tender) {
        var value = tender.estimatedValue();
        if (!profile.active() || (!profile.ufs().isEmpty() && !profile.ufs().contains(tender.uf()))
                || (profile.minValue() != null && (value == null || value.compareTo(profile.minValue()) < 0))
                || (profile.maxValue() != null && (value == null || value.compareTo(profile.maxValue()) > 0))) {
            return false;
        }
        String text = TenderStatus.normalize(tender.title() + " " + tender.description());
        return profile.keywords().isEmpty() || profile.keywords().stream().anyMatch(text::contains);
    }
}
