package vn.chatwell.workspace;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.UUID;

public final class WorkspaceDtos {

    private WorkspaceDtos() {
    }

    public record CreateWorkspaceRequest(
            @NotBlank(message = "Tên workspace không được trống")
            @Size(min = 1, max = 80, message = "Tên workspace tối đa 80 ký tự")
            String name,

            @NotBlank(message = "Slug không được trống")
            @Size(min = 2, max = 50, message = "Slug từ 2 đến 50 ký tự")
            @Pattern(
                    regexp = "^[a-z0-9]+(?:-[a-z0-9]+)*$",
                    message = "Slug chỉ gồm chữ thường, số và dấu gạch ngang"
            )
            String slug
    ) {
    }

    public record WorkspaceSummary(
            UUID id,
            String slug,
            String name,
            WorkspaceRole role,
            Instant createdAt
    ) {
    }

    public record MemberSummary(
            UUID userId,
            String email,
            String displayName,
            WorkspaceRole role,
            Instant joinedAt
    ) {
    }

    public record UpdateMemberRoleRequest(
            @NotNull(message = "Vai trò không được trống")
            WorkspaceRole role
    ) {
    }

    public record CreateInviteRequest(
            @NotNull(message = "Vai trò không được trống")
            WorkspaceRole role,

            @Min(value = 1, message = "Số lượt tối thiểu là 1")
            @Max(value = 1000, message = "Số lượt tối đa là 1000")
            int maxUses,

            @Min(value = 1, message = "Thời hạn tối thiểu 1 giờ")
            @Max(value = 720, message = "Thời hạn tối đa 30 ngày (720 giờ)")
            int expiresInHours
    ) {
    }

    public record InviteSummary(
            UUID id,
            WorkspaceRole role,
            int maxUses,
            int usedCount,
            Instant expiresAt,
            Instant createdAt
    ) {
        public static InviteSummary from(Invite invite) {
            return new InviteSummary(
                    invite.getId(),
                    invite.getRole(),
                    invite.getMaxUses(),
                    invite.getUsedCount(),
                    invite.getExpiresAt(),
                    invite.getCreatedAt()
            );
        }
    }

    public record CreatedInviteResponse(
            UUID id,
            String token,
            WorkspaceRole role,
            int maxUses,
            Instant expiresAt
    ) {
    }
}
