package vn.chatwell.workspace;

import java.util.UUID;

public record PresenceEvent(
        UUID workspaceId,
        UUID userId,
        boolean online
) {
}
