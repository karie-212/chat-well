package vn.chatwell.messaging;

import java.time.Instant;
import java.util.UUID;

public record TypingEvent(
        UUID channelId,
        UUID userId,
        String displayName,
        Instant expiresAt
) {
}
