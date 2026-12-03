package vn.chatwell.channel;

import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import vn.chatwell.shared.domain.DomainException;
import vn.chatwell.workspace.WorkspaceRepository;

@Component
public class ChannelAccessGuard {

    private final ChannelRepository channelRepository;
    private final ChannelMemberRepository channelMemberRepository;
    private final WorkspaceRepository workspaceRepository;

    public ChannelAccessGuard(
            ChannelRepository channelRepository,
            ChannelMemberRepository channelMemberRepository,
            WorkspaceRepository workspaceRepository
    ) {
        this.channelRepository = channelRepository;
        this.channelMemberRepository = channelMemberRepository;
        this.workspaceRepository = workspaceRepository;
    }

    @Transactional(readOnly = true)
    public Channel requireCanAccess(UUID userId, UUID channelId) {
        Channel channel = channelRepository.findById(channelId)
                .orElseThrow(() -> new DomainException(
                        HttpStatus.NOT_FOUND, "CHANNEL_NOT_FOUND", "Không tìm thấy kênh"));

        workspaceRepository.findByIdAndDeletedAtIsNull(channel.getWorkspaceId())
                .orElseThrow(() -> new DomainException(
                        HttpStatus.NOT_FOUND, "WORKSPACE_NOT_FOUND", "Workspace không còn tồn tại"));

        if (!channelMemberRepository.existsById(new ChannelMemberId(channelId, userId))) {
            throw new DomainException(
                    HttpStatus.FORBIDDEN, "NOT_CHANNEL_MEMBER", "Bạn không phải thành viên của kênh này");
        }
        return channel;
    }

    @Transactional(readOnly = true)
    public Channel requireCanSend(UUID userId, UUID channelId) {
        Channel channel = requireCanAccess(userId, channelId);
        if (channel.getArchivedAt() != null) {
            throw new DomainException(
                    HttpStatus.CONFLICT, "CHANNEL_ARCHIVED", "Kênh đã được lưu trữ, không thể gửi tin");
        }
        return channel;
    }
}
