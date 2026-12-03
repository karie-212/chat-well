package vn.chatwell.messaging;

import java.util.UUID;
import vn.chatwell.messaging.MessageDtos.MessageResponse;

public record MessageEvent(
        Kind kind,
        UUID channelId,
        MessageResponse message
) {
    public enum Kind {
        CREATED,
        EDITED,
        DELETED,
        REACTIONS_UPDATED,
        PIN_UPDATED
    }
}
