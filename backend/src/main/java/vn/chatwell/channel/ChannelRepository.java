package vn.chatwell.channel;

import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ChannelRepository extends JpaRepository<Channel, UUID> {

    @Query("""
            SELECT CASE WHEN COUNT(c) > 0 THEN true ELSE false END
            FROM Channel c
            WHERE c.workspaceId = :workspaceId
              AND c.kind <> vn.chatwell.channel.ChannelKind.DM
              AND LOWER(c.name) = LOWER(:name)
            """)
    boolean existsNamedChannel(@Param("workspaceId") UUID workspaceId, @Param("name") String name);

    Optional<Channel> findByWorkspaceIdAndDmKey(UUID workspaceId, String dmKey);

    @Query("""
            SELECT c FROM Channel c
            WHERE c.workspaceId = :workspaceId
              AND (
                (c.kind = vn.chatwell.channel.ChannelKind.PUBLIC AND c.archivedAt IS NULL)
                OR EXISTS (
                    SELECT 1 FROM ChannelMember m
                    WHERE m.id.channelId = c.id AND m.id.userId = :userId
                )
              )
            ORDER BY c.createdAt ASC
            """)
    List<Channel> findVisibleChannels(@Param("workspaceId") UUID workspaceId, @Param("userId") UUID userId);

    @Query(value = "SELECT 1 FROM channels WHERE id = :channelId FOR UPDATE", nativeQuery = true)
    Integer lockChannelRow(@Param("channelId") UUID channelId);

    @Query(value = "UPDATE channels SET last_seq = last_seq + 1 WHERE id = :channelId RETURNING last_seq", nativeQuery = true)
    Long incrementAndGetSeq(@Param("channelId") UUID channelId);
}
