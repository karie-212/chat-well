package vn.chatwell.workspace;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import vn.chatwell.workspace.PresenceService.WorkspacePresenceSnapshot;

@RestController
public class PresenceController {

    public record PresenceResponse(List<UUID> onlineUserIds, List<UserPresence> presences) {
    }

    public record HeartbeatRequest(Boolean idle) {
    }

    public record UpdatePresenceStatusRequest(
            @NotNull(message = "Trạng thái không được trống")
            PresenceStatus status,

            @Size(max = 16, message = "Emoji tối đa 16 ký tự")
            String customEmoji,

            @Size(max = 80, message = "Trạng thái tùy chỉnh tối đa 80 ký tự")
            String customText,

            @Min(value = 0, message = "Thời hạn không được âm")
            @Max(value = 10080, message = "Thời hạn tối đa 7 ngày")
            Integer expiresInMinutes
    ) {
    }

    private final PresenceService presenceService;

    public PresenceController(PresenceService presenceService) {
        this.presenceService = presenceService;
    }

    @GetMapping("/api/workspaces/{workspaceId}/presence")
    public PresenceResponse getWorkspacePresence(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID workspaceId
    ) {
        WorkspacePresenceSnapshot snapshot = presenceService.getWorkspacePresence(
                UUID.fromString(jwt.getSubject()), workspaceId);
        return new PresenceResponse(snapshot.onlineUserIds(), snapshot.presences());
    }

    @GetMapping("/api/presence/me")
    public UserPresence getMyPresence(@AuthenticationPrincipal Jwt jwt) {
        return presenceService.getSelfPresence(UUID.fromString(jwt.getSubject()));
    }

    @PutMapping("/api/presence/status")
    public UserPresence updateMyPresence(
            @AuthenticationPrincipal Jwt jwt,
            @Valid @RequestBody UpdatePresenceStatusRequest request
    ) {
        return presenceService.updatePreference(
                UUID.fromString(jwt.getSubject()),
                request.status(),
                request.customEmoji(),
                request.customText(),
                request.expiresInMinutes()
        );
    }

    @PostMapping("/api/presence/heartbeat")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void restHeartbeat(
            @AuthenticationPrincipal Jwt jwt,
            @RequestBody(required = false) HeartbeatRequest request
    ) {
        boolean idle = request != null && Boolean.TRUE.equals(request.idle());
        presenceService.heartbeat(UUID.fromString(jwt.getSubject()), idle);
    }

    @MessageMapping("/presence/heartbeat")
    public void stompHeartbeat(Principal principal, @Payload(required = false) HeartbeatRequest request) {
        if (principal != null && principal.getName() != null) {
            boolean idle = request != null && Boolean.TRUE.equals(request.idle());
            presenceService.heartbeat(UUID.fromString(principal.getName()), idle);
        }
    }
}
