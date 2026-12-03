package vn.chatwell.channel;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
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
            ChannelKind kind,

            @Size(max = 50, message = "Danh mục tối đa 50 ký tự")
            String category,

            @Size(max = 200, message = "Mô tả kênh tối đa 200 ký tự")
            String topic
    ) {
    }

    public record UpdateChannelRequest(
            @Size(max = 50, message = "Danh mục tối đa 50 ký tự")
            String category,

            @Size(max = 200, message = "Mô tả kênh tối đa 200 ký tự")
            String topic,

            @Min(value = 0, message = "Slowmode không được âm")
            @Max(value = 21600, message = "Slowmode tối đa 21600 giây (6 giờ)")
            Integer slowmodeSeconds
    ) {
    }

    public record UpdateNotificationLevelRequest(
            @NotNull(message = "Mức thông báo không được trống")
            NotificationLevel level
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
            String category,
            String topic,
            int slowmodeSeconds,
            long lastSeq,
            long lastReadSeq,
            long unreadCount,
            NotificationLevel notificationLevel,
            boolean joined,
            Instant archivedAt,
            DmPeer dmPeer
    ) {
    }

    public record MarkReadRequest(
            @Min(value = 0, message = "seq phải lớn hơn hoặc bằng 0")
            long seq
    ) {
    }

    public record MarkUnreadRequest(
            @Min(value = 1, message = "fromSeq phải lớn hơn hoặc bằng 1")
            long fromSeq
    ) {
    }

    public record ReadStateResponse(
            UUID channelId,
            long lastReadSeq,
            long channelLastSeq,
            long unreadCount
    ) {
    }
}
