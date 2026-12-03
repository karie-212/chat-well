package vn.chatwell.messaging;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;
import vn.chatwell.channel.ChannelAccessGuard;
import vn.chatwell.identity.User;
import vn.chatwell.identity.UserRepository;

@Service
public class TypingService {

    public static final String TYPING_EVENTS_TOPIC = "chatwell:typing-events";
    private static final Duration TYPING_TTL = Duration.ofSeconds(4);

    private static final Logger log = LoggerFactory.getLogger(TypingService.class);

    private final ChannelAccessGuard channelAccessGuard;
    private final UserRepository userRepository;
    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;

    public TypingService(
            ChannelAccessGuard channelAccessGuard,
            UserRepository userRepository,
            StringRedisTemplate redisTemplate,
            ObjectMapper objectMapper
    ) {
        this.channelAccessGuard = channelAccessGuard;
        this.userRepository = userRepository;
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
    }

    public void notifyTyping(UUID userId, UUID channelId) {
        channelAccessGuard.requireCanSend(userId, channelId);

        String key = "chatwell:typing:" + channelId + ":" + userId;
        redisTemplate.opsForValue().set(key, "1", TYPING_TTL);

        String displayName = userRepository.findById(userId)
                .map(User::getDisplayName)
                .orElse("Người dùng");

        TypingEvent event = new TypingEvent(channelId, userId, displayName, Instant.now().plus(TYPING_TTL));
        try {
            redisTemplate.convertAndSend(TYPING_EVENTS_TOPIC, objectMapper.writeValueAsString(event));
        } catch (JsonProcessingException ex) {
            log.error("Failed to serialize typing event for channel {}", channelId, ex);
        }
    }
}
