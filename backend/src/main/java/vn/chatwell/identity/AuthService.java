package vn.chatwell.identity;

import java.time.Instant;
import java.util.Locale;
import java.util.UUID;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.chatwell.identity.AuthDtos.AuthResponse;
import vn.chatwell.identity.AuthDtos.LoginRequest;
import vn.chatwell.identity.AuthDtos.RegisterRequest;
import vn.chatwell.identity.AuthDtos.UserResponse;
import vn.chatwell.shared.domain.DomainException;

@Service
public class AuthService {

    public record AuthResult(AuthResponse response, String rawRefreshToken) {
    }

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtTokenService tokenService;
    private final AuthProperties properties;

    public AuthService(
            UserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            PasswordEncoder passwordEncoder,
            JwtTokenService tokenService,
            AuthProperties properties
    ) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.tokenService = tokenService;
        this.properties = properties;
    }

    @Transactional
    public AuthResult register(RegisterRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase(Locale.ROOT);
        if (userRepository.existsByEmailIgnoreCase(normalizedEmail)) {
            throw new DomainException(HttpStatus.CONFLICT, "EMAIL_ALREADY_EXISTS", "Email đã được sử dụng");
        }

        User user = new User(
                normalizedEmail,
                passwordEncoder.encode(request.password()),
                request.displayName().trim()
        );

        try {
            user = userRepository.saveAndFlush(user);
        } catch (DataIntegrityViolationException ex) {
            throw new DomainException(HttpStatus.CONFLICT, "EMAIL_ALREADY_EXISTS", "Email đã được sử dụng");
        }

        return issueSession(user, UUID.randomUUID());
    }

    @Transactional
    public AuthResult login(LoginRequest request) {
        String normalizedEmail = request.email().trim().toLowerCase(Locale.ROOT);
        User user = userRepository.findByEmailIgnoreCaseAndDeletedAtIsNull(normalizedEmail)
                .orElseThrow(() -> new DomainException(
                        HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng"));

        if (user.getPasswordHash() == null || !passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw new DomainException(
                    HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng");
        }

        if (user.getStatus() == UserStatus.LOCKED) {
            throw new DomainException(HttpStatus.FORBIDDEN, "USER_LOCKED", "Tài khoản đã bị khóa");
        }

        return issueSession(user, UUID.randomUUID());
    }

    @Transactional(noRollbackFor = DomainException.class)
    public AuthResult refresh(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            throw new DomainException(HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN", "Thiếu refresh token");
        }

        String tokenHash = tokenService.hashRefreshToken(rawRefreshToken);
        RefreshToken existing = refreshTokenRepository.findByTokenHashForUpdate(tokenHash)
                .orElseThrow(() -> new DomainException(
                        HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN", "Refresh token không hợp lệ"));

        Instant now = Instant.now();

        if (existing.getUsedAt() != null) {
            refreshTokenRepository.revokeFamily(existing.getFamilyId(), now);
            throw new DomainException(
                    HttpStatus.UNAUTHORIZED, "REFRESH_TOKEN_REUSED", "Refresh token đã được sử dụng lại");
        }

        if (existing.getRevokedAt() != null || existing.getExpiresAt().isBefore(now)) {
            throw new DomainException(
                    HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN", "Refresh token đã hết hạn hoặc bị thu hồi");
        }

        User user = userRepository.findById(existing.getUserId())
                .filter(u -> u.getDeletedAt() == null && u.getStatus() == UserStatus.ACTIVE)
                .orElseThrow(() -> new DomainException(
                        HttpStatus.UNAUTHORIZED, "INVALID_REFRESH_TOKEN", "Tài khoản không khả dụng"));

        existing.setUsedAt(now);
        refreshTokenRepository.save(existing);

        return issueSession(user, existing.getFamilyId());
    }

    @Transactional
    public void logout(String rawRefreshToken) {
        if (rawRefreshToken == null || rawRefreshToken.isBlank()) {
            return;
        }
        String tokenHash = tokenService.hashRefreshToken(rawRefreshToken);
        refreshTokenRepository.findByTokenHash(tokenHash)
                .ifPresent(token -> refreshTokenRepository.revokeFamily(token.getFamilyId(), Instant.now()));
    }

    @Transactional(readOnly = true)
    public UserResponse me(UUID userId) {
        User user = userRepository.findById(userId)
                .filter(u -> u.getDeletedAt() == null)
                .orElseThrow(() -> new DomainException(
                        HttpStatus.UNAUTHORIZED, "USER_NOT_FOUND", "Không tìm thấy người dùng"));
        return UserResponse.from(user);
    }

    private AuthResult issueSession(User user, UUID familyId) {
        String accessToken = tokenService.issueAccessToken(user);
        String rawRefreshToken = tokenService.generateRawRefreshToken();
        String refreshHash = tokenService.hashRefreshToken(rawRefreshToken);

        RefreshToken entity = new RefreshToken(
                user.getId(),
                refreshHash,
                familyId,
                Instant.now().plus(properties.refreshTokenTtl())
        );
        refreshTokenRepository.save(entity);

        return new AuthResult(new AuthResponse(accessToken, UserResponse.from(user)), rawRefreshToken);
    }
}
