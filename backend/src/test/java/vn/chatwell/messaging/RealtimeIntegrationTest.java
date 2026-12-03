package vn.chatwell.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.lang.reflect.Type;
import java.time.Instant;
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
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.annotation.Import;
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
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.client.standard.StandardWebSocketClient;
import org.springframework.web.socket.messaging.WebSocketStompClient;
import vn.chatwell.TestcontainersConfiguration;
import vn.chatwell.messaging.MessageDtos.MessageResponse;
import vn.chatwell.messaging.MessageDtos.SendMessageRequest;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(TestcontainersConfiguration.class)
class RealtimeIntegrationTest {

    @LocalServerPort
    private int port;

    @Autowired
    private TestRestTemplate rest;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private TransactionTemplate transactionTemplate;

    @Autowired
    private ApplicationEventPublisher eventPublisher;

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
    }

    @Test
    void rejectsUnauthenticatedStompConnect() {
        StompHeaders emptyHeaders = new StompHeaders();
        assertThatThrownBy(() -> stompClient
                .connectAsync(wsUrl(), new WebSocketHttpHeaders(), emptyHeaders, new StompSessionHandlerAdapter() {})
                .get(5, TimeUnit.SECONDS))
                .isInstanceOf(Exception.class);
    }

    @Test
    void broadcastsCreatedEditedDeletedViaRedisPubSubAndBlocksUnauthorizedSubscribe() throws Exception {
        String aliceToken = register("alice-rt@example.com", "Alice");
        String bobToken = register("bob-rt@example.com", "Bob");
        String outsiderToken = register("outsider-rt@example.com", "Outsider");

        String wsId = createWorkspace(aliceToken, "Realtime WS", "rt-ws");
        addMember(aliceToken, bobToken, wsId);
        String channelId = createChannel(aliceToken, wsId, "live-chat", "PUBLIC");
        postAuth(bobToken, "/api/channels/" + channelId + "/join", Map.of());

        // Bob connects & subscribes to channel topic
        StompSession bobSession = connect(bobToken);
        BlockingQueue<MessageEvent> bobEvents = new LinkedBlockingQueue<>();
        bobSession.subscribe("/topic/channels/" + channelId, eventHandler(bobEvents));

        // Outsider connects and tries to subscribe to channel they don't belong to
        StompSession outsiderSession = connect(outsiderToken);
        BlockingQueue<MessageEvent> outsiderEvents = new LinkedBlockingQueue<>();
        outsiderSession.subscribe("/topic/channels/" + channelId, eventHandler(outsiderEvents));

        // Give subscriptions a moment to register on the broker
        Thread.sleep(250);

        // 1. Alice sends message via REST -> Bob receives CREATED seq=1, outsider receives nothing
        JsonNode restMsg = postAuth(aliceToken, "/api/channels/" + channelId + "/messages",
                Map.of("clientMsgId", "rt-rest-1", "body", "Hello from REST"));
        String msg1Id = restMsg.get("id").asText();

        MessageEvent created1 = bobEvents.poll(5, TimeUnit.SECONDS);
        assertThat(created1).isNotNull();
        assertThat(created1.kind()).isEqualTo(MessageEvent.Kind.CREATED);
        assertThat(created1.message().seq()).isEqualTo(1L);
        assertThat(created1.message().body()).isEqualTo("Hello from REST");
        assertThat(outsiderEvents.poll(300, TimeUnit.MILLISECONDS)).isNull();

        // 2. Bob sends message via STOMP SEND -> Bob receives CREATED seq=2
        bobSession.send("/app/channels/" + channelId + "/messages",
                new SendMessageRequest("rt-stomp-2", "Hello from STOMP", null));

        MessageEvent created2 = bobEvents.poll(5, TimeUnit.SECONDS);
        assertThat(created2).isNotNull();
        assertThat(created2.kind()).isEqualTo(MessageEvent.Kind.CREATED);
        assertThat(created2.message().seq()).isEqualTo(2L);
        assertThat(created2.message().body()).isEqualTo("Hello from STOMP");

        // 3. Alice edits message 1 -> Bob receives EDITED
        exchangeAuth(aliceToken, HttpMethod.PATCH, "/api/messages/" + msg1Id,
                Map.of("body", "Edited realtime"));
        MessageEvent edited = bobEvents.poll(5, TimeUnit.SECONDS);
        assertThat(edited).isNotNull();
        assertThat(edited.kind()).isEqualTo(MessageEvent.Kind.EDITED);
        assertThat(edited.message().body()).isEqualTo("Edited realtime");

        // 3b. Alice reacts and pins message 1 -> Bob receives REACTIONS_UPDATED and PIN_UPDATED
        exchangeAuth(aliceToken, HttpMethod.PUT, "/api/messages/" + msg1Id + "/reactions/👍", null);
        MessageEvent reacted = bobEvents.poll(5, TimeUnit.SECONDS);
        assertThat(reacted).isNotNull();
        assertThat(reacted.kind()).isEqualTo(MessageEvent.Kind.REACTIONS_UPDATED);
        assertThat(reacted.message().reactions()).hasSize(1);
        assertThat(reacted.message().reactions().getFirst().emoji()).isEqualTo("👍");

        exchangeAuth(aliceToken, HttpMethod.POST, "/api/channels/" + channelId + "/pins/" + msg1Id, null);
        MessageEvent pinned = bobEvents.poll(5, TimeUnit.SECONDS);
        assertThat(pinned).isNotNull();
        assertThat(pinned.kind()).isEqualTo(MessageEvent.Kind.PIN_UPDATED);
        assertThat(pinned.message().pinned()).isTrue();

        // 4. Alice deletes message 1 -> Bob receives DELETED
        exchangeAuth(aliceToken, HttpMethod.DELETE, "/api/messages/" + msg1Id, null);
        MessageEvent deleted = bobEvents.poll(5, TimeUnit.SECONDS);
        assertThat(deleted).isNotNull();
        assertThat(deleted.kind()).isEqualTo(MessageEvent.Kind.DELETED);
        assertThat(deleted.message().body()).isEmpty();
        assertThat(deleted.message().deletedAt()).isNotNull();

        // 5. Transaction rollback MUST NOT publish realtime event (AFTER_COMMIT guarantee)
        UUID chUuid = UUID.fromString(channelId);
        transactionTemplate.executeWithoutResult(status -> {
            MessageResponse ghostMsg = new MessageResponse(
                    UUID.randomUUID(), chUuid, 999L, UUID.randomUUID(), "Ghost",
                    "Should never broadcast", null, "rollback-1", null, null, Instant.now()
            );
            eventPublisher.publishEvent(new MessageEvent(MessageEvent.Kind.CREATED, chUuid, ghostMsg));
            status.setRollbackOnly();
        });
        assertThat(bobEvents.poll(400, TimeUnit.MILLISECONDS)).isNull();

        bobSession.disconnect();
        if (outsiderSession.isConnected()) {
            outsiderSession.disconnect();
        }
    }

    private String wsUrl() {
        return "ws://localhost:" + port + "/ws";
    }

    private StompSession connect(String accessToken) throws Exception {
        StompHeaders connectHeaders = new StompHeaders();
        connectHeaders.add("Authorization", "Bearer " + accessToken);
        return stompClient
                .connectAsync(wsUrl(), new WebSocketHttpHeaders(), connectHeaders, new StompSessionHandlerAdapter() {})
                .get(5, TimeUnit.SECONDS);
    }

    private StompFrameHandler eventHandler(BlockingQueue<MessageEvent> queue) {
        return new StompFrameHandler() {
            @Override
            public Type getPayloadType(StompHeaders headers) {
                return MessageEvent.class;
            }

            @Override
            public void handleFrame(StompHeaders headers, Object payload) {
                queue.add((MessageEvent) payload);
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

    private String createChannel(String token, String workspaceId, String name, String kind) throws Exception {
        return postAuth(token, "/api/workspaces/" + workspaceId + "/channels",
                Map.of("name", name, "kind", kind)).get("id").asText();
    }

    private JsonNode postAuth(String token, String path, Object body) throws Exception {
        return exchangeAuth(token, HttpMethod.POST, path, body);
    }

    private JsonNode exchangeAuth(String token, HttpMethod method, String path, Object body) throws Exception {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(MediaType.APPLICATION_JSON);
        ResponseEntity<String> res = rest.exchange(path, method, new HttpEntity<>(body, headers), String.class);
        assertThat(res.getStatusCode().is2xxSuccessful()).isTrue();
        return res.getBody() == null ? null : objectMapper.readTree(res.getBody());
    }
}
