package vn.chatwell.workspace;

import java.security.Principal;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class PresenceController {

    public record PresenceResponse(List<UUID> onlineUserIds) {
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
        List<UUID> onlineIds = presenceService.listOnlineUserIds(UUID.fromString(jwt.getSubject()), workspaceId);
        return new PresenceResponse(onlineIds);
    }

    @PostMapping("/api/presence/heartbeat")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void restHeartbeat(@AuthenticationPrincipal Jwt jwt) {
        presenceService.heartbeat(UUID.fromString(jwt.getSubject()));
    }

    @MessageMapping("/presence/heartbeat")
    public void stompHeartbeat(Principal principal) {
        if (principal != null && principal.getName() != null) {
            presenceService.heartbeat(UUID.fromString(principal.getName()));
        }
    }
}
