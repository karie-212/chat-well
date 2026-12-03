package vn.chatwell.channel;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ChannelMemberRepository extends JpaRepository<ChannelMember, ChannelMemberId> {

    List<ChannelMember> findByWorkspaceIdAndIdUserId(UUID workspaceId, UUID userId);
}
