package vn.chatwell.workspace;

import java.security.Principal;
import java.util.UUID;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.simp.user.SimpUser;
import org.springframework.messaging.simp.user.SimpUserRegistry;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

@Component
public class PresenceDisconnectListener {

    private final SimpUserRegistry userRegistry;
    private final PresenceService presenceService;

    public PresenceDisconnectListener(SimpUserRegistry userRegistry, PresenceService presenceService) {
        this.userRegistry = userRegistry;
        this.presenceService = presenceService;
    }

    @EventListener
    public void onDisconnect(SessionDisconnectEvent event) {
        Principal principal = event.getUser();
        if (principal == null || principal.getName() == null) {
            return;
        }
        SimpUser simpUser = userRegistry.getUser(principal.getName());
        boolean hasOtherSessions = simpUser != null && simpUser.getSessions().stream()
                .anyMatch(s -> !s.getId().equals(event.getSessionId()));
        if (!hasOtherSessions) {
            presenceService.markOffline(UUID.fromString(principal.getName()));
        }
    }
}
