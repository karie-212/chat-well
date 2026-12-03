package vn.chatwell.messaging;

import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import vn.chatwell.messaging.InteractionDtos.BookmarkResponse;
import vn.chatwell.messaging.InteractionDtos.MentionItemResponse;
import vn.chatwell.messaging.InteractionDtos.PinResponse;
import vn.chatwell.messaging.InteractionDtos.ThreadResponse;
import vn.chatwell.messaging.InteractionService.BookmarkResult;
import vn.chatwell.messaging.InteractionService.PinResult;
import vn.chatwell.messaging.MessageDtos.MessageResponse;

@RestController
@RequestMapping("/api")
public class InteractionController {

    private final InteractionService interactionService;

    public InteractionController(InteractionService interactionService) {
        this.interactionService = interactionService;
    }

    @GetMapping("/messages/{messageId}/replies")
    public ThreadResponse getThread(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID messageId
    ) {
        return interactionService.getThread(UUID.fromString(jwt.getSubject()), messageId);
    }

    @PutMapping("/messages/{messageId}/reactions/{emoji}")
    public MessageResponse addReaction(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID messageId,
            @PathVariable String emoji
    ) {
        return interactionService.addReaction(UUID.fromString(jwt.getSubject()), messageId, emoji);
    }

    @DeleteMapping("/messages/{messageId}/reactions/{emoji}")
    public MessageResponse removeReaction(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID messageId,
            @PathVariable String emoji
    ) {
        return interactionService.removeReaction(UUID.fromString(jwt.getSubject()), messageId, emoji);
    }

    @PostMapping("/channels/{channelId}/pins/{messageId}")
    public ResponseEntity<PinResponse> pinMessage(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId,
            @PathVariable UUID messageId
    ) {
        PinResult result = interactionService.pinMessage(UUID.fromString(jwt.getSubject()), channelId, messageId);
        return ResponseEntity
                .status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .body(result.pin());
    }

    @DeleteMapping("/channels/{channelId}/pins/{messageId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unpinMessage(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId,
            @PathVariable UUID messageId
    ) {
        interactionService.unpinMessage(UUID.fromString(jwt.getSubject()), channelId, messageId);
    }

    @GetMapping("/channels/{channelId}/pins")
    public List<PinResponse> listPins(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID channelId
    ) {
        return interactionService.listPins(UUID.fromString(jwt.getSubject()), channelId);
    }

    @PutMapping("/bookmarks/{messageId}")
    public ResponseEntity<MessageResponse> addBookmark(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID messageId
    ) {
        BookmarkResult result = interactionService.addBookmark(UUID.fromString(jwt.getSubject()), messageId);
        return ResponseEntity
                .status(result.created() ? HttpStatus.CREATED : HttpStatus.OK)
                .body(result.message());
    }

    @DeleteMapping("/bookmarks/{messageId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removeBookmark(
            @AuthenticationPrincipal Jwt jwt,
            @PathVariable UUID messageId
    ) {
        interactionService.removeBookmark(UUID.fromString(jwt.getSubject()), messageId);
    }

    @GetMapping("/bookmarks")
    public List<BookmarkResponse> listBookmarks(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) UUID workspaceId
    ) {
        return interactionService.listBookmarks(UUID.fromString(jwt.getSubject()), workspaceId);
    }

    @GetMapping("/mentions")
    public List<MentionItemResponse> listMentions(
            @AuthenticationPrincipal Jwt jwt,
            @RequestParam(required = false) UUID workspaceId
    ) {
        return interactionService.listMentions(UUID.fromString(jwt.getSubject()), workspaceId);
    }
}
