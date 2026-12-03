package vn.chatwell.shared.ws;

import java.security.Principal;
import java.util.List;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Component;
import vn.chatwell.channel.ChannelAccessGuard;
import vn.chatwell.shared.domain.DomainException;
import vn.chatwell.workspace.WorkspaceMemberId;
import vn.chatwell.workspace.WorkspaceMemberRepository;
import vn.chatwell.workspace.WorkspaceRepository;

@Component
public class StompAuthChannelInterceptor implements ChannelInterceptor {

    private static final Pattern TOPIC_CHANNEL_PATTERN =
            Pattern.compile("^/topic/channels/([0-9a-fA-F-]{36})(?:/typing)?$");
    private static final Pattern TOPIC_WORKSPACE_PRESENCE_PATTERN =
            Pattern.compile("^/topic/workspaces/([0-9a-fA-F-]{36})/presence$");
    private static final Pattern SEND_CHANNEL_PATTERN =
            Pattern.compile("^/app/channels/([0-9a-fA-F-]{36})/(messages|typing)$");

    private final JwtDecoder jwtDecoder;
    private final ChannelAccessGuard channelAccessGuard;
    private final WorkspaceRepository workspaceRepository;
    private final WorkspaceMemberRepository workspaceMemberRepository;

    public StompAuthChannelInterceptor(
            JwtDecoder jwtDecoder,
            ChannelAccessGuard channelAccessGuard,
            WorkspaceRepository workspaceRepository,
            WorkspaceMemberRepository workspaceMemberRepository
    ) {
        this.jwtDecoder = jwtDecoder;
        this.channelAccessGuard = channelAccessGuard;
        this.workspaceRepository = workspaceRepository;
        this.workspaceMemberRepository = workspaceMemberRepository;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor accessor = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (accessor == null || accessor.getCommand() == null) {
            return message;
        }

        StompCommand command = accessor.getCommand();
        if (command == StompCommand.CONNECT) {
            authenticateConnect(accessor);
        } else if (command == StompCommand.SUBSCRIBE) {
            authorizeSubscribe(accessor);
        } else if (command == StompCommand.SEND) {
            authorizeSend(accessor);
        }

        return message;
    }

    private void authenticateConnect(StompHeaderAccessor accessor) {
        String authHeader = accessor.getFirstNativeHeader("Authorization");
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            throw new MessagingException("Missing Authorization header");
        }
        String rawToken = authHeader.substring(7).trim();
        try {
            Jwt jwt = jwtDecoder.decode(rawToken);
            UUID userId = UUID.fromString(jwt.getSubject());
            Principal principal = new UsernamePasswordAuthenticationToken(userId.toString(), null, List.of());
            accessor.setUser(principal);
        } catch (JwtException | IllegalArgumentException ex) {
            throw new MessagingException("Invalid access token");
        }
    }

    private void authorizeSubscribe(StompHeaderAccessor accessor) {
        UUID userId = requireUserId(accessor);
        String destination = accessor.getDestination();
        if (destination == null) {
            throw new MessagingException("Missing SUBSCRIBE destination");
        }

        if (destination.startsWith("/topic/channels/")) {
            Matcher matcher = TOPIC_CHANNEL_PATTERN.matcher(destination);
            if (!matcher.matches()) {
                throw new MessagingException("Invalid channel subscription destination");
            }
            UUID channelId = UUID.fromString(matcher.group(1));
            try {
                channelAccessGuard.requireCanAccess(userId, channelId);
            } catch (DomainException ex) {
                throw new MessagingException("Forbidden channel subscription");
            }
        } else if (destination.startsWith("/topic/workspaces/")) {
            Matcher matcher = TOPIC_WORKSPACE_PRESENCE_PATTERN.matcher(destination);
            if (!matcher.matches()) {
                throw new MessagingException("Invalid workspace subscription destination");
            }
            UUID workspaceId = UUID.fromString(matcher.group(1));
            boolean active = workspaceRepository.findByIdAndDeletedAtIsNull(workspaceId).isPresent();
            boolean member = active && workspaceMemberRepository.existsById(new WorkspaceMemberId(workspaceId, userId));
            if (!member) {
                throw new MessagingException("Forbidden workspace subscription");
            }
        }
    }

    private void authorizeSend(StompHeaderAccessor accessor) {
        UUID userId = requireUserId(accessor);
        String destination = accessor.getDestination();
        if (destination == null) {
            throw new MessagingException("Missing SEND destination");
        }

        if (destination.startsWith("/app/channels/")) {
            Matcher matcher = SEND_CHANNEL_PATTERN.matcher(destination);
            if (!matcher.matches()) {
                throw new MessagingException("Invalid channel send destination");
            }
            UUID channelId = UUID.fromString(matcher.group(1));
            try {
                channelAccessGuard.requireCanSend(userId, channelId);
            } catch (DomainException ex) {
                throw new MessagingException("Forbidden channel send");
            }
        }
    }

    private static UUID requireUserId(StompHeaderAccessor accessor) {
        Principal principal = accessor.getUser();
        if (principal == null || principal.getName() == null) {
            throw new MessagingException("Unauthenticated STOMP session");
        }
        return UUID.fromString(principal.getName());
    }
}
