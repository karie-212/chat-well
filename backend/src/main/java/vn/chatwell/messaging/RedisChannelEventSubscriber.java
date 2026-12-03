package vn.chatwell.messaging;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.redis.connection.Message;
import org.springframework.data.redis.connection.MessageListener;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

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
        try {
            MessageEvent event = objectMapper.readValue(message.getBody(), MessageEvent.class);
            messagingTemplate.convertAndSend("/topic/channels/" + event.channelId(), event);
        } catch (IOException ex) {
            log.error("Failed to deserialize channel event from Redis Pub/Sub", ex);
        }
    }
}
