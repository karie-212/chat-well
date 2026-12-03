package vn.chatwell.messaging;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import vn.chatwell.shared.domain.DomainException;

@Service
public class LinkPreviewService {

    public record LinkPreviewResponse(
            String url,
            String title,
            String description,
            String imageUrl,
            String siteName
    ) {
    }

    private static final int MAX_URL_LENGTH = 2048;
    private static final int MAX_REDIRECTS = 3;
    private static final int MAX_BODY_BYTES = 131_072;
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(3);
    private static final Duration CACHE_HIT_TTL = Duration.ofHours(24);
    private static final Duration CACHE_MISS_TTL = Duration.ofMinutes(10);
    private static final String NEGATIVE_CACHE_VALUE = "NONE";

    private static final Pattern META_TAG_PATTERN = Pattern.compile("<meta\\s+[^>]*>", Pattern.CASE_INSENSITIVE);
    private static final Pattern ATTR_PATTERN = Pattern.compile(
            "([a-zA-Z0-9_:-]+)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s\"'>]+))",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern TITLE_PATTERN = Pattern.compile(
            "<title[^>]*>(.*?)</title>",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL
    );

    private final StringRedisTemplate redisTemplate;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public LinkPreviewService(StringRedisTemplate redisTemplate, ObjectMapper objectMapper) {
        this.redisTemplate = redisTemplate;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(REQUEST_TIMEOUT)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    public Optional<LinkPreviewResponse> fetchPreview(String rawUrl) {
        URI initialUri = validatePublicHttpUri(rawUrl);
        String cacheKey = "chatwell:link-preview:" + sha256Hex(initialUri.toString());

        String cached = redisTemplate.opsForValue().get(cacheKey);
        if (NEGATIVE_CACHE_VALUE.equals(cached)) {
            return Optional.empty();
        }
        if (cached != null) {
            try {
                return Optional.of(objectMapper.readValue(cached, LinkPreviewResponse.class));
            } catch (JsonProcessingException ignored) {
                // fall through and refresh cache
            }
        }

        Optional<LinkPreviewResponse> fetched = fetchFollowingSafeRedirects(initialUri);
        cacheResult(cacheKey, fetched);
        return fetched;
    }

    URI validatePublicHttpUri(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank() || rawUrl.length() > MAX_URL_LENGTH) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_URL", "URL không hợp lệ");
        }
        URI uri;
        try {
            uri = URI.create(rawUrl.trim()).normalize();
        } catch (IllegalArgumentException ex) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_URL", "URL không hợp lệ");
        }

        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_URL_SCHEME", "Chỉ hỗ trợ URL http/https");
        }
        if (uri.getUserInfo() != null) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_URL", "URL không được chứa thông tin đăng nhập");
        }

        String host = uri.getHost();
        if (host == null || host.isBlank()) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "INVALID_URL", "URL thiếu tên miền");
        }
        String lowerHost = host.toLowerCase(Locale.ROOT);
        if ("localhost".equals(lowerHost) || lowerHost.endsWith(".local") || lowerHost.endsWith(".internal")) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "BLOCKED_URL", "Không được phép truy cập địa chỉ nội bộ");
        }

        InetAddress[] addresses;
        try {
            addresses = InetAddress.getAllByName(host);
        } catch (UnknownHostException ex) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "UNRESOLVABLE_HOST", "Không phân giải được tên miền");
        }
        if (addresses.length == 0) {
            throw new DomainException(HttpStatus.BAD_REQUEST, "UNRESOLVABLE_HOST", "Không phân giải được tên miền");
        }
        for (InetAddress address : addresses) {
            if (isBlockedAddress(address)) {
                throw new DomainException(HttpStatus.BAD_REQUEST, "BLOCKED_URL", "Không được phép truy cập địa chỉ nội bộ");
            }
        }
        return uri;
    }

    static boolean isBlockedAddress(InetAddress addr) {
        if (addr.isAnyLocalAddress()
                || addr.isLoopbackAddress()
                || addr.isLinkLocalAddress()
                || addr.isSiteLocalAddress()
                || addr.isMulticastAddress()) {
            return true;
        }
        byte[] bytes = addr.getAddress();
        if (bytes.length == 4) {
            int b0 = bytes[0] & 0xFF;
            int b1 = bytes[1] & 0xFF;
            // Carrier-grade NAT 100.64.0.0/10 and benchmark 198.18.0.0/15
            if (b0 == 100 && (b1 & 0xC0) == 64) {
                return true;
            }
            if (b0 == 198 && (b1 == 18 || b1 == 19)) {
                return true;
            }
            if (b0 == 0) {
                return true;
            }
        } else if (bytes.length == 16) {
            // IPv6 Unique Local Address fc00::/7
            int b0 = bytes[0] & 0xFF;
            if ((b0 & 0xFE) == 0xFC) {
                return true;
            }
        }
        return false;
    }

    static Optional<LinkPreviewResponse> parseHtmlPreview(URI pageUri, String html) {
        if (html == null || html.isBlank()) {
            return Optional.empty();
        }
        String ogTitle = null;
        String ogDesc = null;
        String ogImage = null;
        String ogSite = null;
        String metaDesc = null;

        Matcher tagMatcher = META_TAG_PATTERN.matcher(html);
        while (tagMatcher.find()) {
            String tag = tagMatcher.group();
            String key = null;
            String content = null;
            Matcher attrMatcher = ATTR_PATTERN.matcher(tag);
            while (attrMatcher.find()) {
                String attrName = attrMatcher.group(1).toLowerCase(Locale.ROOT);
                String attrVal = attrMatcher.group(2) != null
                        ? attrMatcher.group(2)
                        : attrMatcher.group(3) != null ? attrMatcher.group(3) : attrMatcher.group(4);
                if ("property".equals(attrName) || "name".equals(attrName)) {
                    key = attrVal.toLowerCase(Locale.ROOT);
                } else if ("content".equals(attrName)) {
                    content = attrVal;
                }
            }
            if (key == null || content == null || content.isBlank()) {
                continue;
            }
            switch (key) {
                case "og:title", "twitter:title" -> {
                    if (ogTitle == null) ogTitle = content;
                }
                case "og:description", "twitter:description" -> {
                    if (ogDesc == null) ogDesc = content;
                }
                case "description" -> {
                    if (metaDesc == null) metaDesc = content;
                }
                case "og:image", "twitter:image" -> {
                    if (ogImage == null) ogImage = content;
                }
                case "og:site_name" -> {
                    if (ogSite == null) ogSite = content;
                }
                default -> {
                }
            }
        }

        if (ogTitle == null) {
            Matcher titleMatcher = TITLE_PATTERN.matcher(html);
            if (titleMatcher.find()) {
                ogTitle = titleMatcher.group(1);
            }
        }

        String title = cleanText(ogTitle, 160);
        String description = cleanText(ogDesc != null ? ogDesc : metaDesc, 280);
        String siteName = cleanText(ogSite, 80);
        if (siteName == null) {
            siteName = pageUri.getHost();
        }
        String imageUrl = resolveSafeImageUrl(pageUri, ogImage);

        if (title == null && description == null) {
            return Optional.empty();
        }
        return Optional.of(new LinkPreviewResponse(pageUri.toString(), title, description, imageUrl, siteName));
    }

    private Optional<LinkPreviewResponse> fetchFollowingSafeRedirects(URI startUri) {
        URI current = startUri;
        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            HttpRequest request = HttpRequest.newBuilder(current)
                    .GET()
                    .timeout(REQUEST_TIMEOUT)
                    .header("User-Agent", "ChatWellLinkPreview/1.0")
                    .header("Accept", "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1")
                    .build();

            HttpResponse<InputStream> response;
            try {
                response = httpClient.send(request, HttpResponse.BodyHandlers.ofInputStream());
            } catch (IOException | InterruptedException ex) {
                if (ex instanceof InterruptedException) {
                    Thread.currentThread().interrupt();
                }
                return Optional.empty();
            }

            int status = response.statusCode();
            if (status >= 300 && status < 400) {
                closeQuietly(response.body());
                Optional<String> location = response.headers().firstValue("location");
                if (location.isEmpty() || hop == MAX_REDIRECTS) {
                    return Optional.empty();
                }
                try {
                    URI next = current.resolve(location.get());
                    current = validatePublicHttpUri(next.toString());
                } catch (IllegalArgumentException | DomainException ex) {
                    return Optional.empty();
                }
                continue;
            }

            if (status < 200 || status >= 300) {
                closeQuietly(response.body());
                return Optional.empty();
            }

            String contentType = response.headers().firstValue("content-type").orElse("").toLowerCase(Locale.ROOT);
            if (!contentType.contains("text/html") && !contentType.contains("application/xhtml+xml")) {
                closeQuietly(response.body());
                return Optional.empty();
            }

            String html = readBoundedHtml(response.body());
            return parseHtmlPreview(current, html);
        }
        return Optional.empty();
    }

    private static String readBoundedHtml(InputStream input) {
        try (InputStream in = input) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int total = 0;
            int read;
            while ((read = in.read(buf, 0, Math.min(buf.length, MAX_BODY_BYTES - total))) != -1) {
                out.write(buf, 0, read);
                total += read;
                if (total >= MAX_BODY_BYTES) {
                    break;
                }
            }
            return out.toString(StandardCharsets.UTF_8);
        } catch (IOException ex) {
            return "";
        }
    }

    private void cacheResult(String key, Optional<LinkPreviewResponse> result) {
        if (result.isEmpty()) {
            redisTemplate.opsForValue().set(key, NEGATIVE_CACHE_VALUE, CACHE_MISS_TTL);
            return;
        }
        try {
            redisTemplate.opsForValue().set(key, objectMapper.writeValueAsString(result.get()), CACHE_HIT_TTL);
        } catch (JsonProcessingException ignored) {
            // non-critical cache write
        }
    }

    private static String resolveSafeImageUrl(URI pageUri, String rawImage) {
        if (rawImage == null || rawImage.isBlank()) {
            return null;
        }
        try {
            URI resolved = pageUri.resolve(unescapeHtml(rawImage.trim()));
            String scheme = resolved.getScheme() == null ? "" : resolved.getScheme().toLowerCase(Locale.ROOT);
            if (!"http".equals(scheme) && !"https".equals(scheme)) {
                return null;
            }
            return resolved.toString();
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static String cleanText(String raw, int maxLen) {
        if (raw == null) {
            return null;
        }
        String collapsed = unescapeHtml(raw).replaceAll("\\s+", " ").trim();
        if (collapsed.isEmpty()) {
            return null;
        }
        return collapsed.length() > maxLen ? collapsed.substring(0, maxLen - 1) + "…" : collapsed;
    }

    private static String unescapeHtml(String input) {
        return input
                .replace("&amp;", "&")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&#x27;", "'")
                .replace("&nbsp;", " ");
    }

    private static String sha256Hex(String value) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(md.digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static void closeQuietly(InputStream in) {
        if (in != null) {
            try {
                in.close();
            } catch (IOException ignored) {
                // ignore
            }
        }
    }
}
