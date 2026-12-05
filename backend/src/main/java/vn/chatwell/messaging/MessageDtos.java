package vn.chatwell.messaging;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import vn.chatwell.messaging.InteractionDtos.ReactionSummary;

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

            UUID parentId,

            @Size(max = 100, message = "Tối đa 100 lượt nhắc mỗi tin nhắn")
            List<UUID> mentionedUserIds
    ) {
        public SendMessageRequest(String clientMsgId, String body, UUID parentId) {
            this(clientMsgId, body, parentId, null);
        }
    }

    public record EditMessageRequest(
            @NotBlank(message = "Nội dung tin nhắn không được trống")
            @Size(min = 1, max = 4000, message = "Tin nhắn tối đa 4000 ký tự")
            String body,

            @Size(max = 100, message = "Tối đa 100 lượt nhắc mỗi tin nhắn")
            List<UUID> mentionedUserIds
    ) {
        public EditMessageRequest(String body) {
            this(body, null);
        }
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
            Instant createdAt,
            long replyCount,
            Instant lastReplyAt,
            List<ReactionSummary> reactions,
            List<UUID> mentionedUserIds,
            boolean pinned,
            boolean bookmarked
    ) {
        public MessageResponse(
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
            this(
                    id, channelId, seq, senderId, senderDisplayName, body, parentId, clientMsgId,
                    editedAt, deletedAt, createdAt, 0L, null, List.of(), List.of(), false, false
            );
        }
    }

    public record MessagePageResponse(
            List<MessageResponse> items,
            boolean hasMore,
            Long nextBeforeSeq,
            Long nextAfterSeq
    ) {
    }
}
