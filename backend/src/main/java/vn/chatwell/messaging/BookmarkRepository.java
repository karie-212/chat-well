package vn.chatwell.messaging;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface BookmarkRepository extends JpaRepository<Bookmark, BookmarkId> {

    List<Bookmark> findByIdUserIdOrderByCreatedAtDesc(UUID userId);

    List<Bookmark> findByIdUserIdAndIdMessageIdIn(UUID userId, Collection<UUID> messageIds);

    @Modifying(flushAutomatically = true)
    @Query(value = """
            INSERT INTO bookmarks (user_id, message_id)
            VALUES (:userId, :messageId)
            ON CONFLICT (user_id, message_id) DO NOTHING
            """, nativeQuery = true)
    int insertIgnore(@Param("userId") UUID userId, @Param("messageId") UUID messageId);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM Bookmark b WHERE b.id.userId = :userId AND b.id.messageId = :messageId")
    int deleteBookmark(@Param("userId") UUID userId, @Param("messageId") UUID messageId);
}
