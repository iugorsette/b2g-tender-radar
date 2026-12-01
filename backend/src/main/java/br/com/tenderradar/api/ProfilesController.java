package br.com.tenderradar.api;

import br.com.tenderradar.alerts.ProfilesService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/profiles")
public class ProfilesController {
    private final ProfilesService profiles;

    public ProfilesController(ProfilesService profiles) {
        this.profiles = profiles;
    }

    @GetMapping
    List<ProfilesService.View> list() {
        return profiles.list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ProfilesService.View create(@Valid @RequestBody ProfilesService.Settings settings) {
        return profiles.create(settings);
    }

    @PutMapping("/{id}")
    ProfilesService.View update(@PathVariable UUID id, @Valid @RequestBody ProfilesService.Settings settings) {
        return profiles.update(id, settings).orElseThrow(ProfilesController::notFound);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        if (!profiles.delete(id)) {
            throw notFound();
        }
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Perfil não encontrado.");
    }
}
