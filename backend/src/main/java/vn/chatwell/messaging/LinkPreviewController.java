package vn.chatwell.messaging;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vn.chatwell.messaging.LinkPreviewService.LinkPreviewResponse;

@RestController
@RequestMapping("/api")
public class LinkPreviewController {

    private final LinkPreviewService linkPreviewService;

    public LinkPreviewController(LinkPreviewService linkPreviewService) {
        this.linkPreviewService = linkPreviewService;
    }

    @GetMapping("/link-preview")
    public ResponseEntity<LinkPreviewResponse> preview(@RequestParam("url") String url) {
        return linkPreviewService.fetchPreview(url)
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }
}
