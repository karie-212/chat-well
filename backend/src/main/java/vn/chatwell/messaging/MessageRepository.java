package vn.chatwell.messaging;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface MessageRepository extends JpaRepository<Message, UUID> {

    Optional<Message> findByChannelIdAndSenderIdAndClientMsgId(UUID channelId, UUID senderId, String clientMsgId);

    Optional<Message> findByChannelIdAndId(UUID channelId, UUID id);

    boolean existsByChannelIdAndId(UUID channelId, UUID id);

    List<Message> findByChannelIdAndParentIdOrderBySeqAsc(UUID channelId, UUID parentId);

    @Query("""
            SELECT m.parentId, COUNT(m), MAX(m.createdAt)
            FROM Message m
            WHERE m.parentId IN :parentIds AND m.deletedAt IS NULL
            GROUP BY m.parentId
            """)
    List<Object[]> countActiveRepliesByParentIds(@Param("parentIds") Collection<UUID> parentIds);

    @Query("SELECT m FROM Message m WHERE m.channelId = :channelId ORDER BY m.seq DESC")
    List<Message> findLatest(@Param("channelId") UUID channelId, Pageable pageable);

    @Query("SELECT m FROM Message m WHERE m.channelId = :channelId AND m.seq < :beforeSeq ORDER BY m.seq DESC")
    List<Message> findBeforeSeq(
            @Param("channelId") UUID channelId,
            @Param("beforeSeq") long beforeSeq,
            Pageable pageable
    );

    @Query("SELECT m FROM Message m WHERE m.channelId = :channelId AND m.seq > :afterSeq ORDER BY m.seq ASC")
    List<Message> findAfterSeq(
            @Param("channelId") UUID channelId,
            @Param("afterSeq") long afterSeq,
            Pageable pageable
    );
}
