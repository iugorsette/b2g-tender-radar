package br.com.tenderradar.api;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/session")
class SessionController {
    record View(boolean operator) {}

    @GetMapping
    View current(HttpServletRequest request) {
        return new View(request.isUserInRole("OPERATOR"));
    }
}
