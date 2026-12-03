package vn.chatwell.channel;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.UUID;

public final class ChannelDtos {

    private ChannelDtos() {
    }

    public record CreateChannelRequest(
            @NotBlank(message = "Tên kênh không được trống")
            @Size(min = 1, max = 80, message = "Tên kênh tối đa 80 ký tự")
            String name,

            @NotNull(message = "Loại kênh không được trống")
            ChannelKind kind
    ) {
    }

    public record OpenDmRequest(
            @NotNull(message = "Người nhận không được trống")
            UUID targetUserId
    ) {
    }

    public record InviteChannelMemberRequest(
            @NotNull(message = "Thành viên không được trống")
            UUID userId
    ) {
    }

    public record DmPeer(
            UUID userId,
            String displayName,
            String email
    ) {
    }

    public record ChannelSummary(
            UUID id,
            UUID workspaceId,
            ChannelKind kind,
            String name,
            long lastSeq,
            long unreadCount,
            boolean joined,
            Instant archivedAt,
            DmPeer dmPeer
    ) {
    }
}
