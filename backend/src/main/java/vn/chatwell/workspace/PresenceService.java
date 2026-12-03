package vn.chatwell.workspace;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.chatwell.shared.domain.DomainException;
import vn.chatwell.workspace.WorkspaceDtos.MemberSummary;
import vn.chatwell.workspace.WorkspaceDtos.WorkspaceSummary;

@Service
public class PresenceService {

    public static final String PRESENCE_EVENTS_TOPIC = "chatwell:presence-events";
    private static final Duration PRESENCE_TTL = Duration.ofSeconds(35);

    private static final Logger log = LoggerFactory.getLogger(PresenceService.class);

    private final WorkspaceRepository workspaceRepository;
    private final WorkspaceMemberRepository workspaceMemberRepository;
    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;

    public PresenceService(
            WorkspaceRepository workspaceRepository,
            WorkspaceMemberRepository workspaceMemberRepository,
            StringRedisTemplate redisTemplate,
            ObjectMapper objectMapper
    ) {
        this.workspaceRepository = workspaceRepository;
        this.workspaceMemberRepository = workspaceMemberRepository;
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
    }

    public void heartbeat(UUID userId) {
        String key = presenceKey(userId);
        Boolean wasOnline = redisTemplate.hasKey(key);
        redisTemplate.opsForValue().set(key, "1", PRESENCE_TTL);

        if (!Boolean.TRUE.equals(wasOnline)) {
            broadcastStatusToUserWorkspaces(userId, true);
        }
    }

    public void markOffline(UUID userId) {
        Boolean removed = redisTemplate.delete(presenceKey(userId));
        if (Boolean.TRUE.equals(removed)) {
            broadcastStatusToUserWorkspaces(userId, false);
        }
    }

    @Transactional(readOnly = true)
    public List<UUID> listOnlineUserIds(UUID actorId, UUID workspaceId) {
        workspaceRepository.findByIdAndDeletedAtIsNull(workspaceId)
                .orElseThrow(() -> new DomainException(
                        HttpStatus.NOT_FOUND, "WORKSPACE_NOT_FOUND", "Không tìm thấy workspace"));

        if (!workspaceMemberRepository.existsById(new WorkspaceMemberId(workspaceId, actorId))) {
            throw new DomainException(
                    HttpStatus.FORBIDDEN, "NOT_WORKSPACE_MEMBER", "Bạn không thuộc workspace này");
        }

        List<MemberSummary> members = workspaceMemberRepository.findMembersByWorkspaceId(workspaceId);
        if (members.isEmpty()) {
            return List.of();
        }

        List<String> keys = members.stream().map(m -> presenceKey(m.userId())).toList();
        List<String> values = redisTemplate.opsForValue().multiGet(keys);
        if (values == null) {
            return List.of();
        }

        List<UUID> onlineIds = new ArrayList<>();
        for (int i = 0; i < members.size() && i < values.size(); i++) {
            if (values.get(i) != null) {
                onlineIds.add(members.get(i).userId());
            }
        }
        return onlineIds;
    }

    private void broadcastStatusToUserWorkspaces(UUID userId, boolean online) {
        List<WorkspaceSummary> workspaces = workspaceRepository.findActiveWorkspacesByUserId(userId);
        for (WorkspaceSummary ws : workspaces) {
            PresenceEvent event = new PresenceEvent(ws.id(), userId, online);
            try {
                redisTemplate.convertAndSend(PRESENCE_EVENTS_TOPIC, objectMapper.writeValueAsString(event));
            } catch (JsonProcessingException ex) {
                log.error("Failed to serialize presence event for workspace {}", ws.id(), ex);
            }
        }
    }

    private static String presenceKey(UUID userId) {
        return "chatwell:presence:user:" + userId;
    }
}
