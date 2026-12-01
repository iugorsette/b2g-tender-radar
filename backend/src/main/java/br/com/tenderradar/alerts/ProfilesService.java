package br.com.tenderradar.alerts;

import br.com.tenderradar.domain.tenders.TenderStatus;
import jakarta.validation.constraints.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

@Service
@Transactional
public class ProfilesService {
    public static final List<String> UFS = List.of("AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES",
            "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO",
            "RR", "SC", "SP", "SE", "TO").stream().sorted().toList();

    public record Settings(
            @NotBlank @Size(max = 120) String name,
            boolean active,
            @NotNull @Size(max = 30) List<@NotBlank @Size(max = 80) String> keywords,
            @NotNull @Size(max = 27) List<@NotBlank @Size(min = 2, max = 2) String> ufs,
            @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal minValue,
            @PositiveOrZero @Digits(integer = 14, fraction = 2) BigDecimal maxValue
    ) {
        Settings normalized() {
            if (minValue != null && maxValue != null && minValue.compareTo(maxValue) > 0) {
                throw new IllegalArgumentException("O valor mínimo deve ser menor ou igual ao máximo.");
            }
            var states = ufs.stream().map(uf -> uf.strip().toUpperCase(Locale.ROOT)).distinct().toList();
            if (!UFS.containsAll(states)) {
                throw new IllegalArgumentException("Informe siglas de UFs brasileiras.");
            }
            return new Settings(name.strip(), active,
                    keywords.stream().map(TenderStatus::normalize).map(String::strip).distinct().toList(),
                    states, minValue, maxValue);
        }
    }

    public record View(UUID id, Settings settings) {}

    private final WatchProfileRepository profiles;

    public ProfilesService(WatchProfileRepository profiles) {
        this.profiles = profiles;
    }

    @Transactional(readOnly = true)
    public List<View> list() {
        return profiles.findAllByOrderByNameAscIdAsc().stream().map(ProfilesService::view).toList();
    }

    public View create(Settings settings) {
        return view(profiles.save(new WatchProfile(settings.normalized())));
    }

    public Optional<View> update(UUID id, Settings settings) {
        return profiles.findById(id).map(profile -> {
            profile.update(settings.normalized());
            return view(profile);
        });
    }

    public boolean delete(UUID id) {
        return profiles.findById(id).map(profile -> {
            profiles.delete(profile);
            return true;
        }).orElse(false);
    }

    private static View view(WatchProfile profile) {
        return new View(profile.id(), profile.settings());
    }
}
