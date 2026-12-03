package vn.chatwell.identity;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.UUID;

public final class AuthDtos {

    private AuthDtos() {
    }

    public record RegisterRequest(
            @NotBlank(message = "Email không được trống")
            @Email(message = "Email không hợp lệ")
            String email,

            @NotBlank(message = "Mật khẩu không được trống")
            @Size(min = 8, max = 72, message = "Mật khẩu phải từ 8 đến 72 ký tự")
            String password,

            @NotBlank(message = "Tên hiển thị không được trống")
            @Size(min = 1, max = 50, message = "Tên hiển thị tối đa 50 ký tự")
            String displayName
    ) {
    }

    public record LoginRequest(
            @NotBlank(message = "Email không được trống")
            @Email(message = "Email không hợp lệ")
            String email,

            @NotBlank(message = "Mật khẩu không được trống")
            String password,

            Boolean rememberMe
    ) {
        public boolean isRememberMe() {
            return Boolean.TRUE.equals(rememberMe);
        }
    }

    public record UserResponse(
            UUID id,
            String email,
            String displayName,
            String role
    ) {
        public static UserResponse from(User user) {
            return new UserResponse(
                    user.getId(),
                    user.getEmail(),
                    user.getDisplayName(),
                    user.getSystemRole().name()
            );
        }
    }

    public record AuthResponse(
            String accessToken,
            UserResponse user
    ) {
    }
}
