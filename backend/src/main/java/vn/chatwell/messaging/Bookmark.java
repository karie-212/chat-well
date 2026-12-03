package vn.chatwell.messaging;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "bookmarks")
public class Bookmark {

    @EmbeddedId
    private BookmarkId id;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    protected Bookmark() {
    }

    public Bookmark(UUID userId, UUID messageId) {
        this.id = new BookmarkId(userId, messageId);
    }

    public BookmarkId getId() {
        return id;
    }

    public UUID getUserId() {
        return id.getUserId();
    }

    public UUID getMessageId() {
        return id.getMessageId();
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
