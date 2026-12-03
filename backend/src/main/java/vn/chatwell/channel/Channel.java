package vn.chatwell.channel;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "channels")
public class Channel {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "workspace_id", nullable = false)
    private UUID workspaceId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ChannelKind kind;

    @Column
    private String name;

    @Column(name = "dm_key")
    private String dmKey;

    @Column
    private String category;

    @Column
    private String topic;

    @Column(name = "slowmode_seconds", nullable = false)
    private int slowmodeSeconds = 0;

    @Column(name = "last_seq", nullable = false)
    private long lastSeq = 0;

    @Column(name = "created_by", nullable = false)
    private UUID createdBy;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    @Column(name = "archived_at")
    private Instant archivedAt;

    protected Channel() {
    }

    public static Channel createNamed(UUID workspaceId, ChannelKind kind, String name, UUID createdBy) {
        return createNamed(workspaceId, kind, name, null, null, createdBy);
    }

    public static Channel createNamed(
            UUID workspaceId, ChannelKind kind, String name, String category, String topic, UUID createdBy
    ) {
        if (kind == ChannelKind.DM) {
            throw new IllegalArgumentException("Use createDm for DM channels");
        }
        Channel channel = new Channel();
        channel.workspaceId = workspaceId;
        channel.kind = kind;
        channel.name = name;
        channel.category = normalizeOptional(category);
        channel.topic = normalizeOptional(topic);
        channel.createdBy = createdBy;
        return channel;
    }

    public static Channel createDm(UUID workspaceId, String dmKey, UUID createdBy) {
        Channel channel = new Channel();
        channel.workspaceId = workspaceId;
        channel.kind = ChannelKind.DM;
        channel.dmKey = dmKey;
        channel.createdBy = createdBy;
        return channel;
    }

    public UUID getId() {
        return id;
    }

    public UUID getWorkspaceId() {
        return workspaceId;
    }

    public ChannelKind getKind() {
        return kind;
    }

    public String getName() {
        return name;
    }

    public String getDmKey() {
        return dmKey;
    }

    public String getCategory() {
        return category;
    }

    public String getTopic() {
        return topic;
    }

    public int getSlowmodeSeconds() {
        return slowmodeSeconds;
    }

    public long getLastSeq() {
        return lastSeq;
    }

    public UUID getCreatedBy() {
        return createdBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getArchivedAt() {
        return archivedAt;
    }

    public void updateSettings(String category, String topic, Integer slowmodeSeconds) {
        this.category = normalizeOptional(category);
        this.topic = normalizeOptional(topic);
        if (slowmodeSeconds != null) {
            this.slowmodeSeconds = slowmodeSeconds;
        }
    }

    public void archive(Instant now) {
        this.archivedAt = now;
    }

    private static String normalizeOptional(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }
}
