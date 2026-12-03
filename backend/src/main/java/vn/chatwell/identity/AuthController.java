package vn.chatwell.identity;

import jakarta.validation.Valid;
import java.time.Duration;
import java.util.UUID;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.CookieValue;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vn.chatwell.identity.AuthDtos.AuthResponse;
import vn.chatwell.identity.AuthDtos.LoginRequest;
import vn.chatwell.identity.AuthDtos.RegisterRequest;
import vn.chatwell.identity.AuthDtos.UserResponse;
import vn.chatwell.identity.AuthService.AuthResult;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private static final String REFRESH_COOKIE_NAME = "refresh_token";
    // shortcut: tracks remember-me in an HttpOnly cookie instead of DB; move to refresh_tokens if cross-device session audit is needed
    private static final String REMEMBER_COOKIE_NAME = "remember_me";

    private final AuthService authService;
    private final AuthProperties properties;

    public AuthController(AuthService authService, AuthProperties properties) {
        this.authService = authService;
        this.properties = properties;
    }

    @PostMapping("/register")
    public ResponseEntity<AuthResponse> register(@Valid @RequestBody RegisterRequest request) {
        AuthResult result = authService.register(request);
        return withAuthCookies(ResponseEntity.status(HttpStatus.CREATED), result.rawRefreshToken(), true)
                .body(result.response());
    }

    @PostMapping("/login")
    public ResponseEntity<AuthResponse> login(@Valid @RequestBody LoginRequest request) {
        AuthResult result = authService.login(request);
        return withAuthCookies(ResponseEntity.ok(), result.rawRefreshToken(), request.isRememberMe())
                .body(result.response());
    }

    @PostMapping("/refresh")
    public ResponseEntity<AuthResponse> refresh(
            @CookieValue(name = REFRESH_COOKIE_NAME, required = false) String rawRefreshToken,
            @CookieValue(name = REMEMBER_COOKIE_NAME, required = false) String rememberCookie
    ) {
        AuthResult result = authService.refresh(rawRefreshToken);
        boolean persistent = "1".equals(rememberCookie);
        return withAuthCookies(ResponseEntity.ok(), result.rawRefreshToken(), persistent)
                .body(result.response());
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(
            @CookieValue(name = REFRESH_COOKIE_NAME, required = false) String rawRefreshToken
    ) {
        authService.logout(rawRefreshToken);
        return ResponseEntity.noContent()
                .header(HttpHeaders.SET_COOKIE, buildCookie(REFRESH_COOKIE_NAME, "", Duration.ZERO).toString())
                .header(HttpHeaders.SET_COOKIE, buildCookie(REMEMBER_COOKIE_NAME, "", Duration.ZERO).toString())
                .build();
    }

    @GetMapping("/me")
    public UserResponse me(@AuthenticationPrincipal Jwt jwt) {
        return authService.me(UUID.fromString(jwt.getSubject()));
    }

    private ResponseEntity.BodyBuilder withAuthCookies(
            ResponseEntity.BodyBuilder builder, String rawRefreshToken, boolean persistent
    ) {
        Duration refreshMaxAge = persistent ? properties.refreshTokenTtl() : null;
        ResponseCookie refreshCookie = buildCookie(REFRESH_COOKIE_NAME, rawRefreshToken, refreshMaxAge);
        ResponseCookie rememberCookie = persistent
                ? buildCookie(REMEMBER_COOKIE_NAME, "1", properties.refreshTokenTtl())
                : buildCookie(REMEMBER_COOKIE_NAME, "", Duration.ZERO);
        return builder
                .header(HttpHeaders.SET_COOKIE, refreshCookie.toString())
                .header(HttpHeaders.SET_COOKIE, rememberCookie.toString());
    }

    private ResponseCookie buildCookie(String name, String value, Duration maxAge) {
        ResponseCookie.ResponseCookieBuilder builder = ResponseCookie.from(name, value)
                .httpOnly(true)
                .secure(properties.cookieSecure())
                .sameSite("Lax")
                .path("/api/auth");
        if (maxAge != null) {
            builder.maxAge(maxAge);
        }
        return builder.build();
    }
}
