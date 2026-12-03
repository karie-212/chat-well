package vn.chatwell.messaging;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "pins")
public class Pin {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "channel_id", nullable = false)
    private UUID channelId;

    @Column(name = "message_id", nullable = false)
    private UUID messageId;

    @Column(name = "pinned_by", nullable = false)
    private UUID pinnedBy;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    protected Pin() {
    }

    public Pin(UUID channelId, UUID messageId, UUID pinnedBy) {
        this.channelId = channelId;
        this.messageId = messageId;
        this.pinnedBy = pinnedBy;
    }

    public UUID getId() {
        return id;
    }

    public UUID getChannelId() {
        return channelId;
    }

    public UUID getMessageId() {
        return messageId;
    }

    public UUID getPinnedBy() {
        return pinnedBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
