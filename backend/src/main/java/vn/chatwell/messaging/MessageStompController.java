package vn.chatwell.messaging;

import jakarta.validation.Valid;
import java.security.Principal;
import java.util.UUID;
import org.springframework.messaging.handler.annotation.DestinationVariable;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.stereotype.Controller;
import vn.chatwell.messaging.MessageDtos.SendMessageRequest;

@Controller
public class MessageStompController {

    private final MessageService messageService;

    public MessageStompController(MessageService messageService) {
        this.messageService = messageService;
    }

    @MessageMapping("/channels/{channelId}/messages")
    public void sendMessage(
            @DestinationVariable UUID channelId,
            @Valid @Payload SendMessageRequest request,
            Principal principal
    ) {
        messageService.sendMessage(UUID.fromString(principal.getName()), channelId, request);
    }
}
