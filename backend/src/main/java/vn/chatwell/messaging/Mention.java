package vn.chatwell.messaging;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

@Entity
@Table(name = "mentions")
public class Mention {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    @Column(name = "message_id", nullable = false)
    private UUID messageId;

    @Column(name = "mentioned_user_id", nullable = false)
    private UUID mentionedUserId;

    protected Mention() {
    }

    public Mention(UUID messageId, UUID mentionedUserId) {
        this.messageId = messageId;
        this.mentionedUserId = mentionedUserId;
    }

    public UUID getId() {
        return id;
    }

    public UUID getMessageId() {
        return messageId;
    }

    public UUID getMentionedUserId() {
        return mentionedUserId;
    }
}
