package vn.chatwell.channel;

import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import vn.chatwell.channel.ChannelDtos.ChannelSummary;
import vn.chatwell.channel.ChannelDtos.CreateChannelRequest;
import vn.chatwell.channel.ChannelDtos.InviteChannelMemberRequest;
import vn.chatwell.channel.ChannelDtos.MarkReadRequest;
import vn.chatwell.channel.ChannelDtos.MarkUnreadRequest;
import vn.chatwell.channel.ChannelDtos.OpenDmRequest;
import vn.chatwell.channel.ChannelDtos.ReadStateResponse;
import vn.chatwell.channel.ChannelDtos.UpdateChannelRequest;
import vn.chatwell.channel.ChannelDtos.UpdateNotificationLevelRequest;

@RestController
@RequestMapping("/api")
public class ChannelController {

    private final ChannelService channelService;

    public ChannelController(ChannelService channelService) {
        this.channelService = channelService;
    }

    @PostMapping("/workspaces/{workspaceId}/channels")
    @ResponseStatus(HttpStatus.CREATED)
    public ChannelSummary createChannel(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId,
            @Valid @RequestBody CreateChannelRequest request
    ) {
        return channelService.createChannel(UUID.fromString(jwt.getSubject()), workspaceId, request);
    }

    @PostMapping("/workspaces/{workspaceId}/dm")
    public ChannelSummary openDm(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId,
            @Valid @RequestBody OpenDmRequest request
    ) {
        return channelService.openDm(UUID.fromString(jwt.getSubject()), workspaceId, request.targetUserId());
    }

    @GetMapping("/workspaces/{workspaceId}/channels")
    public List<ChannelSummary> listChannels(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId
    ) {
        return channelService.listVisibleChannels(UUID.fromString(jwt.getSubject()), workspaceId);
    }

    @PostMapping("/channels/{channelId}/join")
    public ChannelSummary joinPublicChannel(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId
    ) {
        return channelService.joinPublicChannel(UUID.fromString(jwt.getSubject()), channelId);
    }

    @PostMapping("/channels/{channelId}/members")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void inviteMember(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId,
            @Valid @RequestBody InviteChannelMemberRequest request
    ) {
        channelService.inviteMember(UUID.fromString(jwt.getSubject()), channelId, request.userId());
    }

    @DeleteMapping("/channels/{channelId}/members/me")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leaveChannel(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId
    ) {
        channelService.leaveChannel(UUID.fromString(jwt.getSubject()), channelId);
    }

    @PostMapping("/channels/{channelId}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void archiveChannel(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId
    ) {
        channelService.archiveChannel(UUID.fromString(jwt.getSubject()), channelId);
    }

    @PatchMapping("/channels/{channelId}")
    public ChannelSummary updateChannel(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId,
            @Valid @RequestBody UpdateChannelRequest request
    ) {
        return channelService.updateChannelSettings(UUID.fromString(jwt.getSubject()), channelId, request);
    }

    @PatchMapping("/channels/{channelId}/notifications")
    public ChannelSummary updateNotifications(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId,
            @Valid @RequestBody UpdateNotificationLevelRequest request
    ) {
        return channelService.updateNotificationLevel(UUID.fromString(jwt.getSubject()), channelId, request.level());
    }

    @PostMapping("/channels/{channelId}/read")
    public ReadStateResponse markRead(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId,
            @Valid @RequestBody MarkReadRequest request
    ) {
        return channelService.markRead(UUID.fromString(jwt.getSubject()), channelId, request.seq());
    }

    @PostMapping("/channels/{channelId}/unread")
    public ReadStateResponse markUnread(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId,
            @Valid @RequestBody MarkUnreadRequest request
    ) {
        return channelService.markUnreadFrom(UUID.fromString(jwt.getSubject()), channelId, request.fromSeq());
    }
}
