package vn.chatwell.messaging;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.connection.Message;
import org.springframework.data.redis.connection.MessageListener;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;
import vn.chatwell.workspace.PresenceEvent;
import vn.chatwell.workspace.PresenceService;

@Component
public class RedisChannelEventSubscriber implements MessageListener {

    private static final Logger log = LoggerFactory.getLogger(RedisChannelEventSubscriber.class);

    private final ObjectMapper objectMapper;
    private final SimpMessagingTemplate messagingTemplate;

    public RedisChannelEventSubscriber(ObjectMapper objectMapper, SimpMessagingTemplate messagingTemplate) {
        this.objectMapper = objectMapper;
        this.messagingTemplate = messagingTemplate;
    }

    @Override
    public void onMessage(Message message, byte[] pattern) {
        String topic = new String(message.getChannel(), StandardCharsets.UTF_8);
        try {
            if (RealtimeEventPublisher.CHANNEL_EVENTS_TOPIC.equals(topic)) {
                MessageEvent event = objectMapper.readValue(message.getBody(), MessageEvent.class);
                messagingTemplate.convertAndSend("/topic/channels/" + event.channelId(), event);
            } else if (TypingService.TYPING_EVENTS_TOPIC.equals(topic)) {
                TypingEvent event = objectMapper.readValue(message.getBody(), TypingEvent.class);
                messagingTemplate.convertAndSend("/topic/channels/" + event.channelId() + "/typing", event);
            } else if (PresenceService.PRESENCE_EVENTS_TOPIC.equals(topic)) {
                PresenceEvent event = objectMapper.readValue(message.getBody(), PresenceEvent.class);
                messagingTemplate.convertAndSend("/topic/workspaces/" + event.workspaceId() + "/presence", event);
            }
        } catch (IOException ex) {
            log.error("Failed to deserialize realtime event from Redis topic {}", topic, ex);
        }
    }
}
