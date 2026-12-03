package vn.chatwell.messaging;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MentionRepository extends JpaRepository<Mention, UUID> {

    List<Mention> findByMessageIdIn(Collection<UUID> messageIds);

    List<Mention> findByMentionedUserId(UUID mentionedUserId);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM Mention m WHERE m.messageId = :messageId")
    int deleteByMessageId(@Param("messageId") UUID messageId);
}
