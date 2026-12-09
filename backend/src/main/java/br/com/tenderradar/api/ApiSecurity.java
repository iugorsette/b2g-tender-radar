package br.com.tenderradar.api;

import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnWebApplication;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.User;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.provisioning.InMemoryUserDetailsManager;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.csrf.CsrfTokenRequestHandler;
import org.springframework.security.web.csrf.XorCsrfTokenRequestAttributeHandler;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;

import java.nio.charset.StandardCharsets;
import java.util.function.Supplier;

@Configuration
@ConditionalOnWebApplication(type = ConditionalOnWebApplication.Type.SERVLET)
class ApiSecurity {
    @Bean
    SecurityFilterChain radarSecurity(HttpSecurity http) throws Exception {
        var csrfCookies = CookieCsrfTokenRepository.withHttpOnlyFalse();
        csrfCookies.setCookieCustomizer(cookie -> cookie.sameSite("Lax"));
        return http
                .csrf(csrf -> csrf.csrfTokenRepository(csrfCookies).csrfTokenRequestHandler(new AngularCsrf()))
                .requestCache(cache -> cache.disable())
                .authorizeHttpRequests(auth -> auth
                        .dispatcherTypeMatchers(DispatcherType.ERROR, DispatcherType.ASYNC).permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/session/csrf").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/v1/session", "/api/v1/tenders", "/api/v1/tenders/*")
                            .hasAnyRole("READER", "OPERATOR")
                        .requestMatchers("/api/v1/participations", "/api/v1/participations/**")
                            .hasAnyRole("READER", "OPERATOR")
                        .requestMatchers("/api/v1/**").hasRole("OPERATOR")
                        .anyRequest().denyAll())
                .formLogin(form -> form.loginPage("/login").loginProcessingUrl("/api/v1/session/login")
                        .permitAll()
                        .successHandler((request, response, authentication) ->
                                response.setStatus(HttpServletResponse.SC_NO_CONTENT))
                        .failureHandler((request, response, error) ->
                                response.setStatus(HttpServletResponse.SC_UNAUTHORIZED)))
                .logout(logout -> logout.logoutUrl("/api/v1/session/logout").deleteCookies("JSESSIONID")
                        .logoutSuccessHandler((request, response, authentication) ->
                                response.setStatus(HttpServletResponse.SC_NO_CONTENT)))
                .exceptionHandling(errors -> errors
                        .defaultAuthenticationEntryPointFor(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED),
                                PathPatternRequestMatcher.withDefaults().matcher("/api/**"))
                        .accessDeniedHandler((request, response, error) -> response.setStatus(
                                SecurityContextHolder.getContext().getAuthentication() == null
                                        ? HttpServletResponse.SC_UNAUTHORIZED : HttpServletResponse.SC_FORBIDDEN)))
                .build();
    }

    @Bean
    BCryptPasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    InMemoryUserDetailsManager radarAccounts(BCryptPasswordEncoder encoder,
            @Value("${radar.auth.operator-password:}") String operatorPassword,
            @Value("${radar.auth.reader-password:}") String readerPassword) {
        var users = new InMemoryUserDetailsManager();
        addAccount(users, encoder, "operator", "OPERATOR", operatorPassword);
        addAccount(users, encoder, "reader", "READER", readerPassword);
        return users;
    }

    private void addAccount(InMemoryUserDetailsManager users, BCryptPasswordEncoder encoder,
                            String username, String role, String password) {
        if (password.isBlank()) {
            return;
        }
        if (password.length() < 12 || password.getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new IllegalArgumentException("A senha de " + username + " deve ter pelo menos 12 caracteres e até 72 bytes.");
        }
        users.createUser(User.withUsername(username).password(encoder.encode(password)).roles(role).build());
    }

    private static final class AngularCsrf implements CsrfTokenRequestHandler {
        private final CsrfTokenRequestHandler form = new XorCsrfTokenRequestAttributeHandler();
        private final CsrfTokenRequestHandler header = new CsrfTokenRequestAttributeHandler();

        @Override
        public void handle(HttpServletRequest request, HttpServletResponse response, Supplier<CsrfToken> token) {
            form.handle(request, response, token);
            token.get();
        }

        @Override
        public String resolveCsrfTokenValue(HttpServletRequest request, CsrfToken token) {
            return (request.getHeader(token.getHeaderName()) == null ? form : header)
                    .resolveCsrfTokenValue(request, token);
        }
    }
}
