package vn.chatwell.messaging;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ReactionRepository extends JpaRepository<Reaction, UUID> {

    List<Reaction> findByMessageIdInOrderByCreatedAtAsc(Collection<UUID> messageIds);

    @Modifying(flushAutomatically = true)
    @Query(value = """
            INSERT INTO reactions (message_id, user_id, emoji)
            VALUES (:messageId, :userId, :emoji)
            ON CONFLICT (message_id, user_id, emoji) DO NOTHING
            """, nativeQuery = true)
    int insertIgnore(@Param("messageId") UUID messageId, @Param("userId") UUID userId, @Param("emoji") String emoji);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM Reaction r WHERE r.messageId = :messageId AND r.userId = :userId AND r.emoji = :emoji")
    int deleteReaction(@Param("messageId") UUID messageId, @Param("userId") UUID userId, @Param("emoji") String emoji);
}
