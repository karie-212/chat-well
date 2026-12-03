package vn.chatwell.workspace;

import java.time.Instant;
import java.util.UUID;

public record PresenceEvent(
        UUID workspaceId,
        UUID userId,
        boolean online,
        PresenceStatus status,
        String customEmoji,
        String customText,
        Instant customExpiresAt
) {
}
