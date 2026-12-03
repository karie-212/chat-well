package vn.chatwell.messaging;

import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.chatwell.messaging.MessageDtos.EditMessageRequest;
import vn.chatwell.messaging.MessageDtos.MessagePageResponse;
import vn.chatwell.messaging.MessageDtos.MessageResponse;
import vn.chatwell.messaging.MessageDtos.SendMessageRequest;
import vn.chatwell.messaging.MessageService.SendResult;

@RestController
@RequestMapping("/api")
public class MessageController {

    private final MessageService messageService;

    public MessageController(MessageService messageService) {
        this.messageService = messageService;
    }

    @PostMapping("/channels/{channelId}/messages")
    public ResponseEntity<MessageResponse> sendMessage(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId,
            @Valid @RequestBody SendMessageRequest request
    ) {
        SendResult result = messageService.sendMessage(UUID.fromString(jwt.getSubject()), channelId, request);
        return ResponseEntity
                .status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .body(result.message());
    }

    @GetMapping("/channels/{channelId}/messages")
    public MessagePageResponse listMessages(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId,
            @RequestParam(required = false) Long beforeSeq,
            @RequestParam(required = false) Long afterSeq,
            @RequestParam(defaultValue = "50") int limit
    ) {
        return messageService.listMessages(
                UUID.fromString(jwt.getSubject()), channelId, beforeSeq, afterSeq, limit);
    }

    @PatchMapping("/messages/{messageId}")
    public MessageResponse editMessage(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID messageId,
            @Valid @RequestBody EditMessageRequest request
    ) {
        return messageService.editMessage(
                UUID.fromString(jwt.getSubject()), messageId, request.body(), request.mentionedUserIds());
    }

    @DeleteMapping("/messages/{messageId}")
    public MessageResponse deleteMessage(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID messageId
    ) {
        return messageService.deleteMessage(UUID.fromString(jwt.getSubject()), messageId);
    }
}
