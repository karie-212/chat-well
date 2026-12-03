package vn.chatwell.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.InetAddress;
import java.net.URI;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import vn.chatwell.messaging.LinkPreviewService.LinkPreviewResponse;
import vn.chatwell.shared.domain.DomainException;

class LinkPreviewServiceTest {

    private final LinkPreviewService service = new LinkPreviewService(null, new ObjectMapper());

    @Test
    void blocksPrivateLoopbackAndInvalidSchemesForSsrfDefense() throws Exception {
        assertThatThrownBy(() -> service.validatePublicHttpUri("http://127.0.0.1:8080/actuator"))
                .isInstanceOf(DomainException.class);
        assertThatThrownBy(() -> service.validatePublicHttpUri("http://localhost:5432"))
                .isInstanceOf(DomainException.class);
        assertThatThrownBy(() -> service.validatePublicHttpUri("http://169.254.169.254/latest/meta-data/"))
                .isInstanceOf(DomainException.class);
        assertThatThrownBy(() -> service.validatePublicHttpUri("http://10.0.0.1/internal"))
                .isInstanceOf(DomainException.class);
        assertThatThrownBy(() -> service.validatePublicHttpUri("http://192.168.1.1/admin"))
                .isInstanceOf(DomainException.class);
        assertThatThrownBy(() -> service.validatePublicHttpUri("file:///etc/passwd"))
                .isInstanceOf(DomainException.class);
        assertThatThrownBy(() -> service.validatePublicHttpUri("javascript:alert(1)"))
                .isInstanceOf(DomainException.class);

        assertThat(LinkPreviewService.isBlockedAddress(InetAddress.getByName("100.64.0.1"))).isTrue();
        assertThat(LinkPreviewService.isBlockedAddress(InetAddress.getByName("fc00::1"))).isTrue();
        assertThat(LinkPreviewService.isBlockedAddress(InetAddress.getByName("8.8.8.8"))).isFalse();
    }

    @Test
    void parsesOpenGraphMetadataAndResolvesRelativeImageUrls() {
        String html = """
                <html><head>
                  <title>Fallback Title</title>
                  <meta property="og:title" content="Chat-Well &amp; Docs" />
                  <meta property="og:description" content="Realtime team chat &quot;built right&quot;" />
                  <meta property="og:image" content="/assets/cover.png" />
                  <meta property="og:site_name" content="Chat-Well" />
                </head><body>hello</body></html>
                """;

        Optional<LinkPreviewResponse> parsed = LinkPreviewService.parseHtmlPreview(
                URI.create("https://example.com/blog/intro"), html);

        assertThat(parsed).isPresent();
        assertThat(parsed.get().title()).isEqualTo("Chat-Well & Docs");
        assertThat(parsed.get().description()).isEqualTo("Realtime team chat \"built right\"");
        assertThat(parsed.get().imageUrl()).isEqualTo("https://example.com/assets/cover.png");
        assertThat(parsed.get().siteName()).isEqualTo("Chat-Well");
    }

    @Test
    void fallsBackToTitleTagAndDropsUnsafeImageSchemes() {
        String html = """
                <html><head>
                  <title>Plain   Page Title</title>
                  <meta property="og:image" content="javascript:alert(1)" />
                </head></html>
                """;

        Optional<LinkPreviewResponse> parsed = LinkPreviewService.parseHtmlPreview(
                URI.create("https://example.com/post"), html);

        assertThat(parsed).isPresent();
        assertThat(parsed.get().title()).isEqualTo("Plain Page Title");
        assertThat(parsed.get().imageUrl()).isNull();
        assertThat(parsed.get().siteName()).isEqualTo("example.com");
    }
}
