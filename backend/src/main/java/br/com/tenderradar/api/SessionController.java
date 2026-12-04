package br.com.tenderradar.api;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/session")
class SessionController {
    record View(boolean operator) {}

    @GetMapping
    View current(HttpServletRequest request) {
        return new View(request.isUserInRole("OPERATOR"));
    }

    @GetMapping("/csrf")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void csrf() {
        // The CSRF filter makes the token available in a cookie before dispatch.
    }
}
