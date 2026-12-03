package vn.chatwell.messaging;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.lang.reflect.Type;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.messaging.converter.MappingJackson2MessageConverter;
import org.springframework.messaging.simp.stomp.StompFrameHandler;
import org.springframework.messaging.simp.stomp.StompHeaders;
import org.springframework.messaging.simp.stomp.StompSession;
import org.springframework.messaging.simp.stomp.StompSessionHandlerAdapter;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import vn.chatwell.TestcontainersConfiguration;
import vn.chatwell.workspace.PresenceEvent;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestcontainersConfiguration.class)
class SyncAndPresenceIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate rest;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private StringRedisTemplate redisTemplate;

    private WebSocketStompClient stompClient;

    @BeforeEach
    void setUp() {
        cleanUp();
        stompClient = new WebSocketStompClient(new StandardWebSocketClient());
        MappingJackson2MessageConverter converter = new MappingJackson2MessageConverter();
        converter.setObjectMapper(objectMapper);
        stompClient.setMessageConverter(converter);
    }

    @AfterEach
    void tearDown() {
        if (stompClient != null) {
            stompClient.stop();
        }
        cleanUp();
    }

    private void cleanUp() {
        jdbc.update("DELETE FROM messages");
        jdbc.update("DELETE FROM channel_members");
        jdbc.update("DELETE FROM channels");
        jdbc.update("DELETE FROM invites");
        jdbc.update("DELETE FROM workspace_members");
        jdbc.update("DELETE FROM workspaces");
        jdbc.update("DELETE FROM refresh_tokens");
        jdbc.update("DELETE FROM users");
        var keys = redisTemplate.keys("chatwell:*");
        if (keys != null && !keys.isEmpty()) {
            redisTemplate.delete(keys);
        }
    }

    @Test
    void markReadNeverRegressesOrExceedsChannelLastSeqAndSyncFillsGaps() throws Exception {
        String aliceToken = register("alice-sync@example.com", "Alice");
        String bobToken = register("bob-sync@example.com", "Bob");

        String wsId = createWorkspace(aliceToken, "Sync WS", "sync-ws");
        addMember(aliceToken, bobToken, wsId);
        String channelId = createChannel(aliceToken, wsId, "sync-room");
        postAuth(bobToken, "/api/channels/" + channelId + "/join", Map.of());

        // Alice sends 5 messages -> Alice has 0 unread, Bob has 5 unread
        for (int i = 1; i <= 5; i++) {
            postAuth(aliceToken, "/api/channels/" + channelId + "/messages",
                    Map.of("clientMsgId", "sync-" + i, "body", "Msg " + i));
        }

        JsonNode aliceChannels = getAuth(aliceToken, "/api/workspaces/" + wsId + "/channels");
        assertThat(aliceChannels.get(0).get("unreadCount").asLong()).isEqualTo(0L);

        JsonNode bobChannels = getAuth(bobToken, "/api/workspaces/" + wsId + "/channels");
        assertThat(bobChannels.get(0).get("unreadCount").asLong()).isEqualTo(5L);

        // Bob marks read up to seq 3 -> lastReadSeq=3, unreadCount=2
        JsonNode read3 = postAuth(bobToken, "/api/channels/" + channelId + "/read", Map.of("seq", 3));
        assertThat(read3.get("lastReadSeq").asLong()).isEqualTo(3L);
        assertThat(read3.get("unreadCount").asLong()).isEqualTo(2L);

        // Bob tries to regress to seq 1 -> GREATEST keeps lastReadSeq=3
        JsonNode regress = postAuth(bobToken, "/api/channels/" + channelId + "/read", Map.of("seq", 1));
        assertThat(regress.get("lastReadSeq").asLong()).isEqualTo(3L);
        assertThat(regress.get("unreadCount").asLong()).isEqualTo(2L);

        // Bob tries to overshoot seq 999 -> LEAST clamps to channel.last_seq=5
        JsonNode clamp = postAuth(bobToken, "/api/channels/" + channelId + "/read", Map.of("seq", 999));
        assertThat(clamp.get("lastReadSeq").asLong()).isEqualTo(5L);
        assertThat(clamp.get("unreadCount").asLong()).isEqualTo(0L);

        // Gap-fill sync afterSeq=2 returns exact missed messages 3, 4, 5
        JsonNode caughtUp = getAuth(bobToken, "/api/channels/" + channelId + "/messages?afterSeq=2&limit=50");
        assertThat(caughtUp.get("items").size()).isEqualTo(3);
        assertThat(caughtUp.get("items").get(0).get("seq").asLong()).isEqualTo(3L);
        assertThat(caughtUp.get("items").get(2).get("seq").asLong()).isEqualTo(5L);
    }

    @Test
    void typingAndOnlinePresenceUseRedisTtlAndRespectAuthorization() throws Exception {
        String aliceToken = register("alice-pres@example.com", "Alice");
        String bobToken = register("bob-pres@example.com", "Bob");
        String outsiderToken = register("outsider-pres@example.com", "Outsider");

        UUID aliceId = findUserId("alice-pres@example.com");

        String wsId = createWorkspace(aliceToken, "Presence WS", "pres-ws");
        addMember(aliceToken, bobToken, wsId);
        String channelId = createChannel(aliceToken, wsId, "lounge");
        postAuth(bobToken, "/api/channels/" + channelId + "/join", Map.of());

        StompSession aliceSession = connect(aliceToken);
        StompSession bobSession = connect(bobToken);
        StompSession outsiderSession = connect(outsiderToken);

        BlockingQueue<TypingEvent> bobTyping = new LinkedBlockingQueue<>();
        BlockingQueue<TypingEvent> outsiderTyping = new LinkedBlockingQueue<>();
        BlockingQueue<PresenceEvent> bobPresence = new LinkedBlockingQueue<>();
        BlockingQueue<PresenceEvent> outsiderPresence = new LinkedBlockingQueue<>();

        bobSession.subscribe("/topic/channels/" + channelId + "/typing", handler(TypingEvent.class, bobTyping));
        bobSession.subscribe("/topic/workspaces/" + wsId + "/presence", handler(PresenceEvent.class, bobPresence));
        outsiderSession.subscribe("/topic/channels/" + channelId + "/typing", handler(TypingEvent.class, outsiderTyping));
        outsiderSession.subscribe("/topic/workspaces/" + wsId + "/presence", handler(PresenceEvent.class, outsiderPresence));

        Thread.sleep(250);

        // Alice sends typing event over STOMP -> Bob receives it, outsider receives nothing
        aliceSession.send("/app/channels/" + channelId + "/typing", Map.of());
        TypingEvent typingEvent = bobTyping.poll(5, TimeUnit.SECONDS);
        assertThat(typingEvent).isNotNull();
        assertThat(typingEvent.userId()).isEqualTo(aliceId);
        assertThat(typingEvent.displayName()).isEqualTo("Alice");
        assertThat(outsiderTyping.poll(250, TimeUnit.MILLISECONDS)).isNull();

        // Alice sends presence heartbeat -> Bob gets online=true & REST presence lists Alice
        aliceSession.send("/app/presence/heartbeat", Map.of());
        PresenceEvent onlineEvent = bobPresence.poll(5, TimeUnit.SECONDS);
        assertThat(onlineEvent).isNotNull();
        assertThat(onlineEvent.userId()).isEqualTo(aliceId);
        assertThat(onlineEvent.online()).isTrue();
        assertThat(outsiderPresence.poll(250, TimeUnit.MILLISECONDS)).isNull();

        JsonNode presenceResp = getAuth(bobToken, "/api/workspaces/" + wsId + "/presence");
        assertThat(presenceResp.get("onlineUserIds").toString()).contains(aliceId.toString());

        // Alice switches to DND with custom status -> Bob receives DND event + REST snapshot includes it
        exchangeAuth(aliceToken, HttpMethod.PUT, "/api/presence/status", Map.of(
                "status", "DND",
                "customEmoji", "🎧",
                "customText", "Đang tập trung",
                "expiresInMinutes", 60
        ));
        PresenceEvent dndEvent = bobPresence.poll(5, TimeUnit.SECONDS);
        assertThat(dndEvent).isNotNull();
        assertThat(dndEvent.online()).isTrue();
        assertThat(dndEvent.status().name()).isEqualTo("DND");
        assertThat(dndEvent.customText()).isEqualTo("Đang tập trung");

        // Alice switches to INVISIBLE -> appears offline to Bob, while /api/presence/me still shows INVISIBLE
        exchangeAuth(aliceToken, HttpMethod.PUT, "/api/presence/status", Map.of(
                "status", "INVISIBLE"
        ));
        PresenceEvent invisibleEvent = bobPresence.poll(5, TimeUnit.SECONDS);
        assertThat(invisibleEvent).isNotNull();
        assertThat(invisibleEvent.online()).isFalse();
        assertThat(invisibleEvent.status().name()).isEqualTo("OFFLINE");

        JsonNode myPresence = getAuth(aliceToken, "/api/presence/me");
        assertThat(myPresence.get("status").asText()).isEqualTo("INVISIBLE");

        // Switch back to ONLINE so disconnect test verifies offline broadcast
        exchangeAuth(aliceToken, HttpMethod.PUT, "/api/presence/status", Map.of("status", "ONLINE"));
        PresenceEvent backOnline = bobPresence.poll(5, TimeUnit.SECONDS);
        assertThat(backOnline).isNotNull();
        assertThat(backOnline.online()).isTrue();

        // Outsider forbidden from reading workspace presence via REST
        HttpHeaders outsiderHeaders = new HttpHeaders();
        outsiderHeaders.setBearerAuth(outsiderToken);
        ResponseEntity<String> forbidden = rest.exchange(
                "/api/workspaces/" + wsId + "/presence", HttpMethod.GET, new HttpEntity<>(outsiderHeaders), String.class);
        assertThat(forbidden.getStatusCode().value()).isEqualTo(403);

        // Alice disconnects -> Bob receives offline event
        aliceSession.disconnect();
        PresenceEvent offlineEvent = bobPresence.poll(5, TimeUnit.SECONDS);
        assertThat(offlineEvent).isNotNull();
        assertThat(offlineEvent.userId()).isEqualTo(aliceId);
        assertThat(offlineEvent.online()).isFalse();

        bobSession.disconnect();
        if (outsiderSession.isConnected()) {
            outsiderSession.disconnect();
        }
    }

    private StompSession connect(String accessToken) throws Exception {
        StompHeaders headers = new StompHeaders();
        headers.add("Authorization", "Bearer " + accessToken);
        return stompClient
                .connectAsync("ws://localhost:" + port + "/ws", new WebSocketHttpHeaders(), headers, new StompSessionHandlerAdapter() {})
                .get(5, TimeUnit.SECONDS);
    }

    private <T> StompFrameHandler handler(Class<T> type, BlockingQueue<T> queue) {
        return new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return type;
            }

            @Override
            @SuppressWarnings("unchecked")
            public void handleFrame(StompHeaders headers, Object payload) {
                queue.add((T) payload);
            }
        };
    }

    private String register(String email, String displayName) throws Exception {
        ResponseEntity<String> res = rest.postForEntity(
                "/api/auth/register",
                Map.of("email", email, "password", "password123", "displayName", displayName),
                String.class
        );
        assertThat(res.getStatusCode().value()).isEqualTo(201);
        return objectMapper.readTree(res.getBody()).get("accessToken").asText();
    }

    private String createWorkspace(String token, String name, String slug) throws Exception {
        return postAuth(token, "/api/workspaces", Map.of("name", name, "slug", slug)).get("id").asText();
    }

    private void addMember(String ownerToken, String memberToken, String workspaceId) throws Exception {
        String invToken = postAuth(ownerToken, "/api/workspaces/" + workspaceId + "/invites",
                Map.of("role", "MEMBER", "maxUses", 5, "expiresInHours", 24)).get("token").asText();
        postAuth(memberToken, "/api/invites/" + invToken + "/accept", Map.of());
    }

    private String createChannel(String token, String workspaceId, String name) throws Exception {
        return postAuth(token, "/api/workspaces/" + workspaceId + "/channels",
                Map.of("name", name, "kind", "PUBLIC")).get("id").asText();
    }

    private JsonNode postAuth(String token, String path, Object body) throws Exception {
        return exchangeAuth(token, HttpMethod.POST, path, body);
    }

    private JsonNode getAuth(String token, String path) throws Exception {
        return exchangeAuth(token, HttpMethod.GET, path, null);
    }

    private JsonNode exchangeAuth(String token, HttpMethod method, String path, Object body) throws Exception {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.APPLICATION_JSON);
        ResponseEntity<String> res = rest.exchange(path, method, new HttpEntity<>(body, headers), String.class);
        assertThat(res.getStatusCode().is2xxSuccessful()).isTrue();
        return res.getBody() == null ? null : objectMapper.readTree(res.getBody());
    }

    private UUID findUserId(String email) {
        return jdbc.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, email);
    }
}
