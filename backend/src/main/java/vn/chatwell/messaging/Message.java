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
@Table(name = "messages")
public class Message {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "channel_id", nullable = false)
    private UUID channelId;

    @Column(nullable = false)
    private long seq;

    @Column(name = "sender_id", nullable = false)
    private UUID senderId;

    @Column(nullable = false)
    private String body;

    @Column(name = "parent_id")
    private UUID parentId;

    @Column(name = "client_msg_id", nullable = false)
    private String clientMsgId;

    @Column(name = "edited_at")
    private Instant editedAt;

    @Column(name = "deleted_at")
    private Instant deletedAt;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    protected Message() {
    }

    public Message(UUID channelId, long seq, UUID senderId, String body, UUID parentId, String clientMsgId) {
        this.channelId = channelId;
        this.seq = seq;
        this.senderId = senderId;
        this.body = body;
        this.parentId = parentId;
        this.clientMsgId = clientMsgId;
    }

    public UUID getId() {
        return id;
    }

    public UUID getChannelId() {
        return channelId;
    }

    public long getSeq() {
        return seq;
    }

    public UUID getSenderId() {
        return senderId;
    }

    public String getBody() {
        return body;
    }

    public UUID getParentId() {
        return parentId;
    }

    public String getClientMsgId() {
        return clientMsgId;
    }

    public Instant getEditedAt() {
        return editedAt;
    }

    public Instant getDeletedAt() {
        return deletedAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void edit(String newBody, Instant now) {
        this.body = newBody;
        this.editedAt = now;
    }

    public void softDelete(Instant now) {
        this.body = "";
        this.deletedAt = now;
    }
}
