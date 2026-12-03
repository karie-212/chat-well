package vn.chatwell.channel;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ChannelMemberRepository extends JpaRepository<ChannelMember, ChannelMemberId> {

    List<ChannelMember> findByWorkspaceIdAndIdUserId(UUID workspaceId, UUID userId);

    List<ChannelMember> findByIdChannelId(UUID channelId);

    List<ChannelMember> findByIdUserId(UUID userId);

    @Query(value = """
            UPDATE channel_members cm
            SET last_read_seq = LEAST(GREATEST(cm.last_read_seq, :seq), c.last_seq)
            FROM channels c
            WHERE cm.channel_id = :channelId
              AND cm.user_id = :userId
              AND c.id = cm.channel_id
            RETURNING cm.last_read_seq
            """, nativeQuery = true)
    Long markReadUpTo(@Param("channelId") UUID channelId, @Param("userId") UUID userId, @Param("seq") long seq);

    @Query(value = """
            UPDATE channel_members cm
            SET last_read_seq = LEAST(GREATEST(:targetLastReadSeq, 0), c.last_seq)
            FROM channels c
            WHERE cm.channel_id = :channelId
              AND cm.user_id = :userId
              AND c.id = cm.channel_id
            RETURNING cm.last_read_seq
            """, nativeQuery = true)
    Long setLastReadSeq(
            @Param("channelId") UUID channelId,
            @Param("userId") UUID userId,
            @Param("targetLastReadSeq") long targetLastReadSeq
    );
}
