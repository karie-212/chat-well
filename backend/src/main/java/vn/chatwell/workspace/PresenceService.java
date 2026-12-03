package vn.chatwell.workspace;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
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
    private static final Duration PREF_TTL = Duration.ofDays(7);

    private static final Logger log = LoggerFactory.getLogger(PresenceService.class);

    public record WorkspacePresenceSnapshot(List<UUID> onlineUserIds, List<UserPresence> presences) {
    }

    private record StoredPreference(
            PresenceStatus status,
            String customEmoji,
            String customText,
            Instant customExpiresAt
    ) {
    }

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
        heartbeat(userId, false);
    }

    public void heartbeat(UUID userId, boolean idle) {
        String key = presenceKey(userId);
        String previousLive = redisTemplate.opsForValue().get(key);
        StoredPreference pref = readPreference(userId);
        UserPresence previousVisible = computeVisible(userId, previousLive, pref, Instant.now());

        String nextLive = idle ? "IDLE" : "ONLINE";
        redisTemplate.opsForValue().set(key, nextLive, PRESENCE_TTL);

        UserPresence nextVisible = computeVisible(userId, nextLive, pref, Instant.now());
        if (!Objects.equals(previousVisible, nextVisible)) {
            broadcastToUserWorkspaces(userId, nextVisible);
        }
    }

    public UserPresence updatePreference(
            UUID userId,
            PresenceStatus requestedStatus,
            String customEmoji,
            String customText,
            Integer expiresInMinutes
    ) {
        if (requestedStatus == null || requestedStatus == PresenceStatus.OFFLINE) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_PRESENCE_STATUS", "Trạng thái không hợp lệ");
        }

        Instant now = Instant.now();
        String normalizedEmoji = normalizeOptional(customEmoji, 16);
        String normalizedText = normalizeOptional(customText, 80);
        Instant expiresAt = null;
        if ((normalizedEmoji != null || normalizedText != null) && expiresInMinutes != null && expiresInMinutes > 0) {
            expiresAt = now.plus(Duration.ofMinutes(Math.min(expiresInMinutes, 10080)));
        }

        PresenceStatus prefStatus = requestedStatus == PresenceStatus.IDLE ? PresenceStatus.ONLINE : requestedStatus;
        StoredPreference pref = new StoredPreference(prefStatus, normalizedEmoji, normalizedText, expiresAt);
        try {
            redisTemplate.opsForValue().set(prefKey(userId), objectMapper.writeValueAsString(pref), PREF_TTL);
        } catch (JsonProcessingException ex) {
            log.error("Failed to serialize presence preference for user {}", userId, ex);
        }

        String nextLive = requestedStatus == PresenceStatus.IDLE ? "IDLE" : "ONLINE";
        redisTemplate.opsForValue().set(presenceKey(userId), nextLive, PRESENCE_TTL);

        UserPresence visible = computeVisible(userId, nextLive, pref, now);
        broadcastToUserWorkspaces(userId, visible);

        return computeSelf(userId, nextLive, pref, now);
    }

    public UserPresence getSelfPresence(UUID userId) {
        String live = redisTemplate.opsForValue().get(presenceKey(userId));
        StoredPreference pref = readPreference(userId);
        return computeSelf(userId, live, pref, Instant.now());
    }

    public void markOffline(UUID userId) {
        String previousLive = redisTemplate.opsForValue().get(presenceKey(userId));
        StoredPreference pref = readPreference(userId);
        UserPresence previousVisible = computeVisible(userId, previousLive, pref, Instant.now());

        Boolean removed = redisTemplate.delete(presenceKey(userId));
        if (Boolean.TRUE.equals(removed) && previousVisible.isVisibleOnline()) {
            broadcastToUserWorkspaces(userId, new UserPresence(userId, PresenceStatus.OFFLINE, null, null, null));
        }
    }

    @Transactional(readOnly = true)
    public List<UUID> listOnlineUserIds(UUID actorId, UUID workspaceId) {
        return getWorkspacePresence(actorId, workspaceId).onlineUserIds();
    }

    @Transactional(readOnly = true)
    public WorkspacePresenceSnapshot getWorkspacePresence(UUID actorId, UUID workspaceId) {
        workspaceRepository.findByIdAndDeletedAtIsNull(workspaceId)
                .orElseThrow(() -> new DomainException(
                        HttpStatus.NOT_FOUND, "WORKSPACE_NOT_FOUND", "Không tìm thấy workspace"));

        if (!workspaceMemberRepository.existsById(new WorkspaceMemberId(workspaceId, actorId))) {
            throw new DomainException(
                    HttpStatus.FORBIDDEN, "NOT_WORKSPACE_MEMBER", "Bạn không thuộc workspace này");
        }

        List<MemberSummary> members = workspaceMemberRepository.findMembersByWorkspaceId(workspaceId);
        if (members.isEmpty()) {
            return new WorkspacePresenceSnapshot(List.of(), List.of());
        }

        List<String> liveKeys = members.stream().map(m -> presenceKey(m.userId())).toList();
        List<String> prefKeys = members.stream().map(m -> prefKey(m.userId())).toList();
        List<String> liveValues = redisTemplate.opsForValue().multiGet(liveKeys);
        List<String> prefValues = redisTemplate.opsForValue().multiGet(prefKeys);

        Instant now = Instant.now();
        List<UUID> onlineIds = new ArrayList<>();
        List<UserPresence> presences = new ArrayList<>();
        for (int i = 0; i < members.size(); i++) {
            UUID memberId = members.get(i).userId();
            String live = liveValues != null && i < liveValues.size() ? liveValues.get(i) : null;
            String rawPref = prefValues != null && i < prefValues.size() ? prefValues.get(i) : null;
            StoredPreference pref = parsePreference(rawPref);

            UserPresence visible = computeVisible(memberId, live, pref, now);
            if (visible.isVisibleOnline()) {
                onlineIds.add(memberId);
                presences.add(visible);
            }
        }
        return new WorkspacePresenceSnapshot(onlineIds, presences);
    }

    private void broadcastToUserWorkspaces(UUID userId, UserPresence visible) {
        List<WorkspaceSummary> workspaces = workspaceRepository.findActiveWorkspacesByUserId(userId);
        for (WorkspaceSummary ws : workspaces) {
            PresenceEvent event = new PresenceEvent(
                    ws.id(),
                    userId,
                    visible.isVisibleOnline(),
                    visible.status(),
                    visible.customEmoji(),
                    visible.customText(),
                    visible.customExpiresAt()
            );
            try {
                redisTemplate.convertAndSend(PRESENCE_EVENTS_TOPIC, objectMapper.writeValueAsString(event));
            } catch (JsonProcessingException ex) {
                log.error("Failed to serialize presence event for workspace {}", ws.id(), ex);
            }
        }
    }

    private StoredPreference readPreference(UUID userId) {
        return parsePreference(redisTemplate.opsForValue().get(prefKey(userId)));
    }

    private StoredPreference parsePreference(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readValue(raw, StoredPreference.class);
        } catch (JsonProcessingException ex) {
            return null;
        }
    }

    private static UserPresence computeVisible(UUID userId, String live, StoredPreference pref, Instant now) {
        if (live == null) {
            return new UserPresence(userId, PresenceStatus.OFFLINE, null, null, null);
        }
        if (pref != null && pref.status() == PresenceStatus.INVISIBLE) {
            return new UserPresence(userId, PresenceStatus.OFFLINE, null, null, null);
        }
        PresenceStatus effective;
        if (pref != null && pref.status() == PresenceStatus.DND) {
            effective = PresenceStatus.DND;
        } else if ("IDLE".equals(live)) {
            effective = PresenceStatus.IDLE;
        } else {
            effective = PresenceStatus.ONLINE;
        }
        return withActiveCustomStatus(userId, effective, pref, now);
    }

    private static UserPresence computeSelf(UUID userId, String live, StoredPreference pref, Instant now) {
        if (pref != null && pref.status() == PresenceStatus.INVISIBLE) {
            return withActiveCustomStatus(userId, PresenceStatus.INVISIBLE, pref, now);
        }
        if (live == null) {
            PresenceStatus fallback = pref != null && pref.status() != null ? pref.status() : PresenceStatus.ONLINE;
            return withActiveCustomStatus(userId, fallback, pref, now);
        }
        return computeVisible(userId, live, pref, now);
    }

    private static UserPresence withActiveCustomStatus(
            UUID userId, PresenceStatus status, StoredPreference pref, Instant now
    ) {
        if (pref == null) {
            return new UserPresence(userId, status, null, null, null);
        }
        boolean expired = pref.customExpiresAt() != null && !pref.customExpiresAt().isAfter(now);
        if (expired) {
            return new UserPresence(userId, status, null, null, null);
        }
        return new UserPresence(userId, status, pref.customEmoji(), pref.customText(), pref.customExpiresAt());
    }

    private static String normalizeOptional(String raw, int maxLen) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    private static String presenceKey(UUID userId) {
        return "chatwell:presence:user:" + userId;
    }

    private static String prefKey(UUID userId) {
        return "chatwell:presence:pref:" + userId;
    }
}
