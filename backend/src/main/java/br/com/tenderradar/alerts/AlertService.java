package br.com.tenderradar.alerts;

import br.com.tenderradar.domain.tenders.Tender;
import br.com.tenderradar.domain.tenders.TenderSnapshot;
import br.com.tenderradar.domain.tenders.TenderSource;
import br.com.tenderradar.ingestion.TenderSourceClient;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class AlertService {
    private final WatchProfileRepository profiles;
    private final TenderAlertRepository alerts;
    private final ApplicationEventPublisher events;
    private final TenderSource source;

    public AlertService(WatchProfileRepository profiles, TenderAlertRepository alerts,
                        ApplicationEventPublisher events, TenderSourceClient client) {
        this.profiles = profiles;
        this.alerts = alerts;
        this.events = events;
        source = client.source();
    }

    public void recordMatches(Tender tender, TenderSnapshot snapshot) {
        for (var profile : profiles.findByActiveTrueOrderById()) {
            if (WatchMatcher.matches(profile.settings(), snapshot)) {
                var alert = alerts.save(new TenderAlert(profile, tender));
                events.publishEvent(alert.view());
            }
        }
    }

    @Transactional(readOnly = true)
    public List<TenderAlert.View> recent() {
        return alerts.findTop50BySourceOrderByCreatedAtDescIdDesc(source).stream().map(TenderAlert::view).toList();
    }
}
