package vn.chatwell.messaging;

import java.util.List;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.listener.ChannelTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;
import vn.chatwell.workspace.PresenceService;

@Configuration
public class RedisRealtimeConfig {

    @Bean
    RedisMessageListenerContainer redisMessageListenerContainer(
            RedisConnectionFactory connectionFactory,
            RedisChannelEventSubscriber subscriber
    ) {
        RedisMessageListenerContainer container = new RedisMessageListenerContainer();
        container.setConnectionFactory(connectionFactory);
        container.addMessageListener(subscriber, List.of(
                ChannelTopic.of(RealtimeEventPublisher.CHANNEL_EVENTS_TOPIC),
                ChannelTopic.of(TypingService.TYPING_EVENTS_TOPIC),
                ChannelTopic.of(PresenceService.PRESENCE_EVENTS_TOPIC)
        ));
        return container;
    }
}
