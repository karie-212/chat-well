package vn.chatwell.workspace;

import java.time.Instant;
import java.util.UUID;

public record UserPresence(
        UUID userId,
        PresenceStatus status,
        String customEmoji,
        String customText,
        Instant customExpiresAt
) {
    public boolean isVisibleOnline() {
        return status == PresenceStatus.ONLINE
                || status == PresenceStatus.IDLE
                || status == PresenceStatus.DND;
    }
}
