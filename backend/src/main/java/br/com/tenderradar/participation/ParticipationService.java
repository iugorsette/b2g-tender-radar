package br.com.tenderradar.participation;

import br.com.tenderradar.participation.Participation.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

@Service
public class ParticipationService {
    public record Details(Entry entry, List<History> history) {}

    public static class Missing extends RuntimeException {}
    public static class Conflict extends RuntimeException {}

    private static final Map<Stage, String> STAGES = Map.of(
            Stage.TRIAGE, "Triagem",
            Stage.PREPARING, "Preparando proposta",
            Stage.SUBMITTED, "Proposta enviada",
            Stage.FOLLOWING, "Acompanhando disputa e resultado",
            Stage.CLOSED, "Encerrado");

    private final ParticipationRepository repository;

    ParticipationService(ParticipationRepository repository) {
        this.repository = repository;
    }

    public List<Entry> list(String account) {
        return repository.list(account);
    }

    public Optional<Details> find(String account, UUID id) {
        return repository.find(account, id)
                .map(entry -> new Details(entry, repository.history(account, id, entry.version())));
    }

    @Transactional
    public Details follow(String account, UUID id) {
        if (repository.create(account, id)) {
            repository.record(account, id, 0, "Edital adicionado à triagem.");
            repository.enqueue(id);
        }
        return find(account, id).orElseThrow(Missing::new);
    }

    @Transactional
    public Details update(String account, UUID id, int version, Work work) {
        Entry current = requireVersion(account, id, version);
        work.validate();
        String message = current.work().stage() == work.stage()
                ? "Ficha atualizada." : "Etapa alterada para " + STAGES.get(work.stage()) + ".";
        return save(account, id, current, work, current.reviewedTenderRevision(),
                current.reviewedOfficialRevision(), message);
    }

    @Transactional
    public Details review(String account, UUID id, int version, int tenderRevision, int officialRevision) {
        Entry current = requireVersion(account, id, version);
        if (current.tenderRevision() != tenderRevision || current.officialRevision() != officialRevision) {
            throw new Conflict();
        }
        if (!current.needsReview()) {
            return find(account, id).orElseThrow(Missing::new);
        }
        return save(account, id, current, current.work(), tenderRevision, officialRevision,
                "Mudanças oficiais marcadas como revisadas.");
    }

    private Entry requireVersion(String account, UUID id, int version) {
        Entry entry = repository.find(account, id).orElseThrow(Missing::new);
        if (entry.version() != version) {
            throw new Conflict();
        }
        return entry;
    }

    private Details save(String account, UUID id, Entry current, Work work, int tenderSeen, int officialSeen,
                         String message) {
        if (!repository.update(account, id, current.version(), work, tenderSeen, officialSeen)) {
            throw new Conflict();
        }
        repository.record(account, id, current.version() + 1, message);
        return find(account, id).orElseThrow(Missing::new);
    }
}
