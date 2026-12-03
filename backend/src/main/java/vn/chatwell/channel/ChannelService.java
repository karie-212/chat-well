package vn.chatwell.channel;

import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.chatwell.channel.ChannelDtos.ChannelSummary;
import vn.chatwell.channel.ChannelDtos.CreateChannelRequest;
import vn.chatwell.channel.ChannelDtos.DmPeer;
import vn.chatwell.channel.ChannelDtos.ReadStateResponse;
import vn.chatwell.channel.ChannelDtos.UpdateChannelRequest;
import vn.chatwell.identity.User;
import vn.chatwell.identity.UserRepository;
import vn.chatwell.shared.domain.DomainException;
import vn.chatwell.workspace.WorkspaceMember;
import vn.chatwell.workspace.WorkspaceMemberId;
import vn.chatwell.workspace.WorkspaceMemberRepository;
import vn.chatwell.workspace.WorkspaceRepository;

@Service
public class ChannelService {

    private final ChannelRepository channelRepository;
    private final ChannelMemberRepository channelMemberRepository;
    private final WorkspaceRepository workspaceRepository;
    private final WorkspaceMemberRepository workspaceMemberRepository;
    private final UserRepository userRepository;
    private final ChannelAccessGuard channelAccessGuard;

    public ChannelService(
            ChannelRepository channelRepository,
            ChannelMemberRepository channelMemberRepository,
            WorkspaceRepository workspaceRepository,
            WorkspaceMemberRepository workspaceMemberRepository,
            UserRepository userRepository,
            ChannelAccessGuard channelAccessGuard
    ) {
        this.channelRepository = channelRepository;
        this.channelMemberRepository = channelMemberRepository;
        this.workspaceRepository = workspaceRepository;
        this.workspaceMemberRepository = workspaceMemberRepository;
        this.userRepository = userRepository;
        this.channelAccessGuard = channelAccessGuard;
    }

    @Transactional
    public ChannelSummary createChannel(UUID actorId, UUID workspaceId, CreateChannelRequest request) {
        requireActiveWorkspaceMember(workspaceId, actorId);

        if (request.kind() == ChannelKind.DM) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_CHANNEL_KIND", "Dùng endpoint DM để tạo tin nhắn trực tiếp");
        }

        String name = request.name().trim();
        if (channelRepository.existsNamedChannel(workspaceId, name)) {
            throw new DomainException(HttpStatus.CONFLICT, "CHANNEL_NAME_TAKEN", "Tên kênh đã tồn tại trong workspace");
        }

        Channel channel;
        try {
            channel = channelRepository.saveAndFlush(Channel.createNamed(
                    workspaceId, request.kind(), name, request.category(), request.topic(), actorId));
        } catch (DataIntegrityViolationException ex) {
            throw new DomainException(HttpStatus.CONFLICT, "CHANNEL_NAME_TAKEN", "Tên kênh đã tồn tại trong workspace");
        }

        channelMemberRepository.save(new ChannelMember(channel.getId(), actorId, workspaceId));

        return toSummary(channel, 0L, NotificationLevel.ALL, true, null);
    }

    @Transactional
    public ChannelSummary openDm(UUID actorId, UUID workspaceId, UUID targetUserId) {
        requireActiveWorkspaceMember(workspaceId, actorId);

        if (actorId.equals(targetUserId)) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "CANNOT_DM_SELF", "Không thể tạo DM với chính mình");
        }
        if (!workspaceMemberRepository.existsById(new WorkspaceMemberId(workspaceId, targetUserId))) {
            throw new DomainException(HttpStatus.NOT_FOUND, "TARGET_NOT_IN_WORKSPACE", "Người nhận không thuộc workspace này");
        }

        String dmKey = buildDmKey(actorId, targetUserId);
        Channel channel = channelRepository.findByWorkspaceIdAndDmKey(workspaceId, dmKey)
                .orElseGet(() -> createDmChannel(workspaceId, dmKey, actorId, targetUserId));

        ChannelMember membership = channelMemberRepository
                .findById(new ChannelMemberId(channel.getId(), actorId))
                .orElseGet(() -> channelMemberRepository.save(new ChannelMember(channel.getId(), actorId, workspaceId)));

        User peer = userRepository.findById(targetUserId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "Không tìm thấy người dùng"));

        return toSummary(
                channel,
                membership.getLastReadSeq(),
                membership.getNotificationLevel(),
                true,
                new DmPeer(peer.getId(), peer.getDisplayName(), peer.getEmail())
        );
    }

    @Transactional(readOnly = true)
    public List<ChannelSummary> listVisibleChannels(UUID actorId, UUID workspaceId) {
        requireActiveWorkspaceMember(workspaceId, actorId);

        List<Channel> channels = channelRepository.findVisibleChannels(workspaceId, actorId);
        Map<UUID, ChannelMember> memberships = channelMemberRepository
                .findByWorkspaceIdAndIdUserId(workspaceId, actorId)
                .stream()
                .collect(Collectors.toMap(m -> m.getId().getChannelId(), Function.identity()));

        Map<UUID, UUID> dmPeerIds = new HashMap<>();
        Set<UUID> peerIdsToLoad = new HashSet<>();
        for (Channel channel : channels) {
            if (channel.getKind() == ChannelKind.DM && channel.getDmKey() != null) {
                UUID peerId = extractPeerId(channel.getDmKey(), actorId);
                if (peerId != null) {
                    dmPeerIds.put(channel.getId(), peerId);
                    peerIdsToLoad.add(peerId);
                }
            }
        }

        Map<UUID, User> peerUsers = peerIdsToLoad.isEmpty()
                ? Map.of()
                : userRepository.findAllById(peerIdsToLoad).stream()
                        .collect(Collectors.toMap(User::getId, Function.identity()));

        return channels.stream().map(channel -> {
            ChannelMember member = memberships.get(channel.getId());
            boolean joined = member != null;
            long lastReadSeq = joined ? member.getLastReadSeq() : 0L;
            NotificationLevel notificationLevel = joined ? member.getNotificationLevel() : NotificationLevel.ALL;
            DmPeer dmPeer = null;
            UUID peerId = dmPeerIds.get(channel.getId());
            if (peerId != null) {
                User peer = peerUsers.get(peerId);
                if (peer != null) {
                    dmPeer = new DmPeer(peer.getId(), peer.getDisplayName(), peer.getEmail());
                }
            }
            return toSummary(channel, lastReadSeq, notificationLevel, joined, dmPeer);
        }).toList();
    }

    @Transactional
    public ChannelSummary joinPublicChannel(UUID actorId, UUID channelId) {
        Channel channel = channelRepository.findById(channelId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "CHANNEL_NOT_FOUND", "Không tìm thấy kênh"));

        requireActiveWorkspaceMember(channel.getWorkspaceId(), actorId);

        if (channel.getKind() != ChannelKind.PUBLIC) {
            throw new DomainException(HttpStatus.FORBIDDEN, "CANNOT_SELF_JOIN", "Chỉ có thể tự tham gia kênh công khai");
        }
        if (channel.getArchivedAt() != null) {
            throw new DomainException(HttpStatus.CONFLICT, "CHANNEL_ARCHIVED", "Kênh đã được lưu trữ");
        }

        ChannelMember member = channelMemberRepository.findById(new ChannelMemberId(channelId, actorId))
                .orElseGet(() -> channelMemberRepository.save(
                        new ChannelMember(channelId, actorId, channel.getWorkspaceId())));

        return toSummary(channel, member.getLastReadSeq(), member.getNotificationLevel(), true, null);
    }

    @Transactional
    public void inviteMember(UUID actorId, UUID channelId, UUID targetUserId) {
        Channel channel = channelAccessGuard.requireCanSend(actorId, channelId);

        if (channel.getKind() == ChannelKind.DM) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "CANNOT_INVITE_TO_DM", "Không thể mời thêm người vào kênh DM");
        }
        if (!workspaceMemberRepository.existsById(new WorkspaceMemberId(channel.getWorkspaceId(), targetUserId))) {
            throw new DomainException(HttpStatus.NOT_FOUND, "TARGET_NOT_IN_WORKSPACE", "Người dùng không thuộc workspace này");
        }

        ChannelMemberId targetId = new ChannelMemberId(channelId, targetUserId);
        if (!channelMemberRepository.existsById(targetId)) {
            channelMemberRepository.save(new ChannelMember(channelId, targetUserId, channel.getWorkspaceId()));
        }
    }

    @Transactional
    public void leaveChannel(UUID actorId, UUID channelId) {
        Channel channel = channelAccessGuard.requireCanAccess(actorId, channelId);
        if (channel.getKind() == ChannelKind.DM) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "CANNOT_LEAVE_DM", "Không thể rời kênh DM");
        }
        channelMemberRepository.deleteById(new ChannelMemberId(channelId, actorId));
    }

    @Transactional
    public void archiveChannel(UUID actorId, UUID channelId) {
        Channel channel = channelRepository.findById(channelId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "CHANNEL_NOT_FOUND", "Không tìm thấy kênh"));

        WorkspaceMember actor = requireActiveWorkspaceMember(channel.getWorkspaceId(), actorId);
        if (!actor.getRole().canManageInvites()) {
            throw new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Chỉ OWNER hoặc ADMIN mới được lưu trữ kênh");
        }
        if (channel.getKind() == ChannelKind.DM) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "CANNOT_ARCHIVE_DM", "Không thể lưu trữ kênh DM");
        }
        if (channel.getArchivedAt() == null) {
            channel.archive(Instant.now());
            channelRepository.save(channel);
        }
    }

    @Transactional
    public ChannelSummary updateChannelSettings(UUID actorId, UUID channelId, UpdateChannelRequest request) {
        Channel channel = channelRepository.findById(channelId)
                .orElseThrow(() -> new DomainException(HttpStatus.NOT_FOUND, "CHANNEL_NOT_FOUND", "Không tìm thấy kênh"));

        WorkspaceMember actor = requireActiveWorkspaceMember(channel.getWorkspaceId(), actorId);
        if (!actor.getRole().canManageInvites()) {
            throw new DomainException(HttpStatus.FORBIDDEN, "FORBIDDEN", "Chỉ OWNER hoặc ADMIN mới được chỉnh cài đặt kênh");
        }
        if (channel.getKind() == ChannelKind.DM) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "CANNOT_UPDATE_DM", "Không thể chỉnh cài đặt kênh DM");
        }
        if (channel.getArchivedAt() != null) {
            throw new DomainException(HttpStatus.CONFLICT, "CHANNEL_ARCHIVED", "Kênh đã được lưu trữ");
        }

        channel.updateSettings(request.category(), request.topic(), request.slowmodeSeconds());
        channel = channelRepository.saveAndFlush(channel);

        ChannelMember member = channelMemberRepository.findById(new ChannelMemberId(channelId, actorId)).orElse(null);
        boolean joined = member != null;
        long lastReadSeq = joined ? member.getLastReadSeq() : 0L;
        NotificationLevel level = joined ? member.getNotificationLevel() : NotificationLevel.ALL;
        return toSummary(channel, lastReadSeq, level, joined, null);
    }

    @Transactional
    public ChannelSummary updateNotificationLevel(UUID actorId, UUID channelId, NotificationLevel level) {
        Channel channel = channelAccessGuard.requireCanAccess(actorId, channelId);
        ChannelMember member = channelMemberRepository.findById(new ChannelMemberId(channelId, actorId))
                .orElseThrow(() -> new DomainException(HttpStatus.FORBIDDEN, "NOT_CHANNEL_MEMBER", "Bạn chưa tham gia kênh này"));
        member.setNotificationLevel(level);
        channelMemberRepository.saveAndFlush(member);

        DmPeer dmPeer = resolveDmPeer(channel, actorId);
        return toSummary(channel, member.getLastReadSeq(), member.getNotificationLevel(), true, dmPeer);
    }

    @Transactional
    public ReadStateResponse markRead(UUID actorId, UUID channelId, long seq) {
        Channel channel = channelAccessGuard.requireCanAccess(actorId, channelId);
        Long updatedReadSeq = channelMemberRepository.markReadUpTo(channelId, actorId, Math.max(0L, seq));
        long lastReadSeq = updatedReadSeq != null ? updatedReadSeq : 0L;
        long channelLastSeq = Math.max(channel.getLastSeq(), lastReadSeq);
        long unreadCount = Math.max(0L, channelLastSeq - lastReadSeq);
        return new ReadStateResponse(channelId, lastReadSeq, channelLastSeq, unreadCount);
    }

    @Transactional
    public ReadStateResponse markUnreadFrom(UUID actorId, UUID channelId, long fromSeq) {
        Channel channel = channelAccessGuard.requireCanAccess(actorId, channelId);
        long targetLastRead = Math.max(0L, fromSeq - 1);
        Long updatedReadSeq = channelMemberRepository.setLastReadSeq(channelId, actorId, targetLastRead);
        long lastReadSeq = updatedReadSeq != null ? updatedReadSeq : 0L;
        long channelLastSeq = Math.max(channel.getLastSeq(), lastReadSeq);
        long unreadCount = Math.max(0L, channelLastSeq - lastReadSeq);
        return new ReadStateResponse(channelId, lastReadSeq, channelLastSeq, unreadCount);
    }

    private DmPeer resolveDmPeer(Channel channel, UUID selfId) {
        if (channel.getKind() != ChannelKind.DM || channel.getDmKey() == null) {
            return null;
        }
        UUID peerId = extractPeerId(channel.getDmKey(), selfId);
        if (peerId == null) {
            return null;
        }
        return userRepository.findById(peerId)
                .map(peer -> new DmPeer(peer.getId(), peer.getDisplayName(), peer.getEmail()))
                .orElse(null);
    }

    private Channel createDmChannel(UUID workspaceId, String dmKey, UUID actorId, UUID targetUserId) {
        try {
            Channel created = channelRepository.saveAndFlush(Channel.createDm(workspaceId, dmKey, actorId));
            channelMemberRepository.save(new ChannelMember(created.getId(), actorId, workspaceId));
            channelMemberRepository.save(new ChannelMember(created.getId(), targetUserId, workspaceId));
            return created;
        } catch (DataIntegrityViolationException ex) {
            return channelRepository.findByWorkspaceIdAndDmKey(workspaceId, dmKey)
                    .orElseThrow(() -> ex);
        }
    }

    private WorkspaceMember requireActiveWorkspaceMember(UUID workspaceId, UUID userId) {
        workspaceRepository.findByIdAndDeletedAtIsNull(workspaceId)
                .orElseThrow(() -> new DomainException(
                        HttpStatus.NOT_FOUND, "WORKSPACE_NOT_FOUND", "Không tìm thấy workspace"));
        return workspaceMemberRepository.findById(new WorkspaceMemberId(workspaceId, userId))
                .orElseThrow(() -> new DomainException(
                        HttpStatus.FORBIDDEN, "NOT_WORKSPACE_MEMBER", "Bạn không thuộc workspace này"));
    }

    private static ChannelSummary toSummary(
            Channel channel,
            long lastReadSeq,
            NotificationLevel notificationLevel,
            boolean joined,
            DmPeer dmPeer
    ) {
        long unread = joined ? Math.max(0L, channel.getLastSeq() - lastReadSeq) : 0L;
        return new ChannelSummary(
                channel.getId(),
                channel.getWorkspaceId(),
                channel.getKind(),
                channel.getName(),
                channel.getCategory(),
                channel.getTopic(),
                channel.getSlowmodeSeconds(),
                channel.getLastSeq(),
                lastReadSeq,
                unread,
                notificationLevel,
                joined,
                channel.getArchivedAt(),
                dmPeer
        );
    }

    static String buildDmKey(UUID u1, UUID u2) {
        String s1 = u1.toString();
        String s2 = u2.toString();
        return s1.compareTo(s2) <= 0 ? s1 + ":" + s2 : s2 + ":" + s1;
    }

    private static UUID extractPeerId(String dmKey, UUID selfId) {
        String[] parts = dmKey.split(":");
        if (parts.length != 2) {
            return null;
        }
        String selfStr = selfId.toString();
        if (parts[0].equals(selfStr)) {
            return UUID.fromString(parts[1]);
        }
        if (parts[1].equals(selfStr)) {
            return UUID.fromString(parts[0]);
        }
        return null;
    }
}
