package vn.chatwell.channel;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "channel_members")
public class ChannelMember {

    @EmbeddedId
    private ChannelMemberId id;

    @Column(name = "workspace_id", nullable = false)
    private UUID workspaceId;

    @Column(name = "last_read_seq", nullable = false)
    private long lastReadSeq = 0;

    @Column(nullable = false)
    private boolean muted = false;

    @Enumerated(EnumType.STRING)
    @Column(name = "notification_level", nullable = false)
    private NotificationLevel notificationLevel = NotificationLevel.ALL;

    @Column(name = "joined_at", nullable = false, updatable = false)
    private Instant joinedAt = Instant.now();

    protected ChannelMember() {
    }

    public ChannelMember(UUID channelId, UUID userId, UUID workspaceId) {
        this.id = new ChannelMemberId(channelId, userId);
        this.workspaceId = workspaceId;
    }

    public ChannelMemberId getId() {
        return id;
    }

    public UUID getWorkspaceId() {
        return workspaceId;
    }

    public long getLastReadSeq() {
        return lastReadSeq;
    }

    public boolean isMuted() {
        return muted;
    }

    public NotificationLevel getNotificationLevel() {
        return notificationLevel;
    }

    public void setNotificationLevel(NotificationLevel notificationLevel) {
        this.notificationLevel = notificationLevel;
        this.muted = notificationLevel == NotificationLevel.NONE;
    }

    public Instant getJoinedAt() {
        return joinedAt;
    }
}
