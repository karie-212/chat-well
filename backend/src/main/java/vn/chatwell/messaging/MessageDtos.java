package vn.chatwell.messaging;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public final class MessageDtos {

    private MessageDtos() {
    }

    public record SendMessageRequest(
            @NotBlank(message = "clientMsgId không được trống")
            @Size(min = 1, max = 128, message = "clientMsgId tối đa 128 ký tự")
            String clientMsgId,

            @NotBlank(message = "Nội dung tin nhắn không được trống")
            @Size(min = 1, max = 4000, message = "Tin nhắn tối đa 4000 ký tự")
            String body,

            UUID parentId
    ) {
    }

    public record EditMessageRequest(
            @NotBlank(message = "Nội dung tin nhắn không được trống")
            @Size(min = 1, max = 4000, message = "Tin nhắn tối đa 4000 ký tự")
            String body
    ) {
    }

    public record MessageResponse(
            UUID id,
            UUID channelId,
            long seq,
            UUID senderId,
            String senderDisplayName,
            String body,
            UUID parentId,
            String clientMsgId,
            Instant editedAt,
            Instant deletedAt,
            Instant createdAt
    ) {
    }

    public record MessagePageResponse(
            List<MessageResponse> items,
            boolean hasMore,
            Long nextBeforeSeq,
            Long nextAfterSeq
    ) {
    }
}
