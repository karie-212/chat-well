package vn.chatwell.messaging;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface PinRepository extends JpaRepository<Pin, UUID> {

    List<Pin> findByChannelIdOrderByCreatedAtDesc(UUID channelId);

    List<Pin> findByMessageIdIn(Collection<UUID> messageIds);

    Optional<Pin> findByChannelIdAndMessageId(UUID channelId, UUID messageId);

    @Modifying(flushAutomatically = true)
    @Query(value = """
            INSERT INTO pins (channel_id, message_id, pinned_by)
            VALUES (:channelId, :messageId, :pinnedBy)
            ON CONFLICT (channel_id, message_id) DO NOTHING
            """, nativeQuery = true)
    int insertIgnore(@Param("channelId") UUID channelId, @Param("messageId") UUID messageId, @Param("pinnedBy") UUID pinnedBy);

    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM Pin p WHERE p.channelId = :channelId AND p.messageId = :messageId")
    int deletePin(@Param("channelId") UUID channelId, @Param("messageId") UUID messageId);
}
