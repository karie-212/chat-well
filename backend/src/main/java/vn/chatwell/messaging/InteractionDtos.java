package vn.chatwell.messaging;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import vn.chatwell.channel.ChannelKind;
import vn.chatwell.messaging.MessageDtos.MessageResponse;

public final class InteractionDtos {

    private InteractionDtos() {
    }

    public record ReactionSummary(
            String emoji,
            int count,
            List<UUID> userIds
    ) {
    }

    public record ThreadResponse(
            MessageResponse parent,
            List<MessageResponse> replies
    ) {
    }

    public record PinResponse(
            UUID id,
            UUID channelId,
            UUID messageId,
            UUID pinnedBy,
            String pinnedByDisplayName,
            Instant createdAt,
            MessageResponse message
    ) {
    }

    public record BookmarkResponse(
            UUID messageId,
            UUID channelId,
            UUID workspaceId,
            ChannelKind channelKind,
            String channelName,
            Instant createdAt,
            MessageResponse message
    ) {
    }

    public record MentionItemResponse(
            UUID messageId,
            UUID channelId,
            UUID workspaceId,
            ChannelKind channelKind,
            String channelName,
            MessageResponse message
    ) {
    }
}
