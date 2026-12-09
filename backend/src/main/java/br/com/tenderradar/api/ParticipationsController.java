package br.com.tenderradar.api;

import br.com.tenderradar.participation.Participation.Entry;
import br.com.tenderradar.participation.Participation.Work;
import br.com.tenderradar.participation.ParticipationService;
import br.com.tenderradar.participation.ParticipationService.Details;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.*;

import java.security.Principal;
import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/participations")
class ParticipationsController {
    record Update(@NotNull @PositiveOrZero Integer version, @NotNull @Valid Work work) {}
    record Review(@NotNull @PositiveOrZero Integer version, @NotNull @PositiveOrZero Integer tenderRevision,
                  @NotNull @PositiveOrZero Integer officialRevision) {}

    private final ParticipationService service;

    ParticipationsController(ParticipationService service) {
        this.service = service;
    }

    @GetMapping
    List<Entry> list(Principal user) {
        return service.list(user.getName());
    }

    @GetMapping("/{id}")
    Details details(Principal user, @PathVariable UUID id) {
        return service.find(user.getName(), id).orElseThrow(ParticipationService.Missing::new);
    }

    @PostMapping("/{id}")
    Details follow(Principal user, @PathVariable UUID id) {
        return service.follow(user.getName(), id);
    }

    @PutMapping("/{id}")
    Details update(Principal user, @PathVariable UUID id, @Valid @RequestBody Update update) {
        return service.update(user.getName(), id, update.version(), update.work());
    }

    @PostMapping("/{id}/review")
    Details review(Principal user, @PathVariable UUID id, @Valid @RequestBody Review review) {
        return service.review(user.getName(), id, review.version(), review.tenderRevision(), review.officialRevision());
    }

    @ExceptionHandler(ParticipationService.Missing.class)
    ProblemDetail missing() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.NOT_FOUND, "Edital ou ficha não encontrado.");
    }

    @ExceptionHandler(ParticipationService.Conflict.class)
    ProblemDetail conflict() {
        return ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT,
                "A ficha ou os dados oficiais mudaram. Recarregue a ficha para ver os dados atuais.");
    }
}
