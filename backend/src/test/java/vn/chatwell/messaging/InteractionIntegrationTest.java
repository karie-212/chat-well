package vn.chatwell.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import vn.chatwell.TestcontainersConfiguration;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class InteractionIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM bookmarks");
        jdbc.update("DELETE FROM pins");
        jdbc.update("DELETE FROM mentions");
        jdbc.update("DELETE FROM reactions");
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
    void threadRepliesPreserveSeqAndRejectCrossChannelNestedAndDeletedParent() throws Exception {
        UserSession alice = register("alice-th@example.com", "Alice");
        UserSession bob = register("bob-th@example.com", "Bob");
        UserSession outsider = register("outsider-th@example.com", "Outsider");

        String wsId = createWorkspace(alice.token, "Thread WS", "thread-ws");
        addWorkspaceMember(alice.token, bob.token, wsId);
        String channelA = createChannel(alice.token, wsId, "ch-a");
        String channelB = createChannel(alice.token, wsId, "ch-b");
        joinChannel(bob.token, channelA);

        String rootId = sendMessage(alice.token, channelA, "Root topic", null, null);
        String reply1Id = sendMessage(bob.token, channelA, "First reply", rootId, null);
        String reply2Id = sendMessage(alice.token, channelA, "Second reply", rootId, null);

        // Thread endpoint returns parent with replyCount=2 and ordered replies
        mockMvc.perform(get("/api/messages/" + rootId + "/replies")
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.parent.id").value(rootId))
                .andExpect(jsonPath("$.parent.replyCount").value(2))
                .andExpect(jsonPath("$.parent.lastReplyAt").isNotEmpty())
                .andExpect(jsonPath("$.replies.length()").value(2))
                .andExpect(jsonPath("$.replies[0].id").value(reply1Id))
                .andExpect(jsonPath("$.replies[0].seq").value(2))
                .andExpect(jsonPath("$.replies[1].id").value(reply2Id))
                .andExpect(jsonPath("$.replies[1].seq").value(3));

        // Opening thread from a child reply resolves cleanly to root
        mockMvc.perform(get("/api/messages/" + reply1Id + "/replies")
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.parent.id").value(rootId))
                .andExpect(jsonPath("$.replies.length()").value(2));

        // Outsider blocked
        mockMvc.perform(get("/api/messages/" + rootId + "/replies")
                        .header("Authorization", "Bearer " + outsider.token))
                .andExpect(status().isForbidden());

        // Cross-channel parent rejected (404)
        mockMvc.perform(post("/api/channels/" + channelB + "/messages")
                        .header("Authorization", "Bearer " + alice.token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clientMsgId", UUID.randomUUID().toString(),
                                "body", "Cross channel reply",
                                "parentId", rootId
                        ))))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("PARENT_NOT_FOUND"));

        // Nested 2nd-level reply rejected (400)
        mockMvc.perform(post("/api/channels/" + channelA + "/messages")
                        .header("Authorization", "Bearer " + alice.token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clientMsgId", UUID.randomUUID().toString(),
                                "body", "Reply to reply",
                                "parentId", reply1Id
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("NESTED_THREAD_NOT_ALLOWED"));

        // Replying to soft-deleted root rejected (409), while idempotent retry of an earlier reply still returns 200
        String deletableRoot = sendMessage(alice.token, channelA, "Temp root", null, null);
        String earlierReplyClientId = UUID.randomUUID().toString();
        MvcResult earlierReplyRes = mockMvc.perform(post("/api/channels/" + channelA + "/messages")
                        .header("Authorization", "Bearer " + bob.token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clientMsgId", earlierReplyClientId,
                                "body", "Reply before delete",
                                "parentId", deletableRoot
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        String earlierReplyId = objectMapper.readTree(earlierReplyRes.getResponse().getContentAsString()).get("id").asText();

        mockMvc.perform(delete("/api/messages/" + deletableRoot)
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isOk());

        // Idempotent retry of reply sent before parent deletion succeeds (200 OK) with same id
        mockMvc.perform(post("/api/channels/" + channelA + "/messages")
                        .header("Authorization", "Bearer " + bob.token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clientMsgId", earlierReplyClientId,
                                "body", "Reply before delete",
                                "parentId", deletableRoot
                        ))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(earlierReplyId));

        // New reply after parent deletion rejected (409)
        mockMvc.perform(post("/api/channels/" + channelA + "/messages")
                        .header("Authorization", "Bearer " + bob.token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clientMsgId", UUID.randomUUID().toString(),
                                "body", "Reply after delete",
                                "parentId", deletableRoot
                        ))))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("PARENT_DELETED"));
    }

    @Test
    void mentionsPersistOnlyForChannelMembersAndUpdateOnEditAndDelete() throws Exception {
        UserSession alice = register("alice-mn@example.com", "Alice");
        UserSession bob = register("bob-mn@example.com", "Bob");
        UserSession charlie = register("charlie-mn@example.com", "Charlie");

        String wsId = createWorkspace(alice.token, "Mention WS", "mention-ws");
        addWorkspaceMember(alice.token, bob.token, wsId);
        addWorkspaceMember(alice.token, charlie.token, wsId);
        String channelId = createChannel(alice.token, wsId, "dev");
        joinChannel(bob.token, channelId);
        // Charlie is in workspace but NOT a member of #dev

        String msgId = sendMessage(
                alice.token,
                channelId,
                "Nhờ @bob-mn review PR, đừng ping @charlie-mn và bỏ qua `@alice-mn` trong code",
                null,
                List.of(charlie.userId) // client tries to inject non-member Charlie
        );

        // Only Bob should be persisted in mentions table
        List<UUID> storedMentions = jdbc.queryForList(
                "SELECT mentioned_user_id FROM mentions WHERE message_id = ?",
                UUID.class,
                UUID.fromString(msgId)
        );
        assertThat(storedMentions).containsExactly(UUID.fromString(bob.userId));

        // Bob sees mention in /api/mentions; Charlie sees nothing
        mockMvc.perform(get("/api/mentions?workspaceId=" + wsId)
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].messageId").value(msgId));

        mockMvc.perform(get("/api/mentions?workspaceId=" + wsId)
                        .header("Authorization", "Bearer " + charlie.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        // Editing message to remove @bob-mn clears mention
        mockMvc.perform(patch("/api/messages/" + msgId)
                        .header("Authorization", "Bearer " + alice.token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"Đã xong rồi cảm ơn mọi người\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mentionedUserIds.length()").value(0));

        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM mentions WHERE message_id = ?",
                Integer.class,
                UUID.fromString(msgId)
        )).isZero();
    }

    @Test
    void reactionsPinsAndBookmarksEnforceIdempotencyAndAccessControl() throws Exception {
        UserSession alice = register("alice-rx@example.com", "Alice");
        UserSession bob = register("bob-rx@example.com", "Bob");
        UserSession outsider = register("outsider-rx@example.com", "Outsider");

        String wsId = createWorkspace(alice.token, "Interact WS", "interact-ws");
        addWorkspaceMember(alice.token, bob.token, wsId);
        String channelA = createChannel(alice.token, wsId, "ch-a");
        String channelB = createChannel(alice.token, wsId, "ch-b");
        joinChannel(bob.token, channelA);

        String msgId = sendMessage(alice.token, channelA, "Thông báo quan trọng", null, null);

        // Reactions: Alice adds 👍 twice (idempotent), Bob adds 👍 and 🔥
        mockMvc.perform(put("/api/messages/{id}/reactions/{emoji}", msgId, "👍")
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reactions.length()").value(1))
                .andExpect(jsonPath("$.reactions[0].emoji").value("👍"))
                .andExpect(jsonPath("$.reactions[0].count").value(1));

        mockMvc.perform(put("/api/messages/{id}/reactions/{emoji}", msgId, "👍")
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reactions[0].count").value(1));

        mockMvc.perform(put("/api/messages/{id}/reactions/{emoji}", msgId, "👍")
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reactions[0].count").value(2));

        mockMvc.perform(put("/api/messages/{id}/reactions/{emoji}", msgId, "🔥")
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reactions.length()").value(2));

        // Outsider cannot react
        mockMvc.perform(put("/api/messages/{id}/reactions/{emoji}", msgId, "👍")
                        .header("Authorization", "Bearer " + outsider.token))
                .andExpect(status().isForbidden());

        // Alice removes 👍 -> count drops to 1
        mockMvc.perform(delete("/api/messages/{id}/reactions/{emoji}", msgId, "👍")
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.reactions[0].emoji").value("👍"))
                .andExpect(jsonPath("$.reactions[0].count").value(1));

        // Pins: cross-channel pin rejected (404)
        mockMvc.perform(post("/api/channels/" + channelB + "/pins/" + msgId)
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isNotFound());

        // Same-channel pin succeeds (201), repeat returns 200 (idempotent)
        mockMvc.perform(post("/api/channels/" + channelA + "/pins/" + msgId)
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.messageId").value(msgId))
                .andExpect(jsonPath("$.message.pinned").value(true));

        mockMvc.perform(post("/api/channels/" + channelA + "/pins/" + msgId)
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/channels/" + channelA + "/pins")
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].messageId").value(msgId));

        // Bookmarks: private to Bob
        mockMvc.perform(put("/api/bookmarks/" + msgId)
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.bookmarked").value(true));

        mockMvc.perform(put("/api/bookmarks/" + msgId)
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isOk());

        // Alice's message feed shows pinned=true, bookmarked=false; Bob's shows bookmarked=true
        mockMvc.perform(get("/api/channels/" + channelA + "/messages")
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].pinned").value(true))
                .andExpect(jsonPath("$.items[0].bookmarked").value(false));

        mockMvc.perform(get("/api/bookmarks?workspaceId=" + wsId)
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].channelName").value("ch-a"));

        mockMvc.perform(get("/api/bookmarks?workspaceId=" + wsId)
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        // Bob leaves channel -> bookmarked message no longer visible to Bob
        mockMvc.perform(delete("/api/channels/" + channelA + "/members/me")
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/bookmarks?workspaceId=" + wsId)
                        .header("Authorization", "Bearer " + bob.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));

        // Soft-deleting pinned message clears pin automatically
        mockMvc.perform(delete("/api/messages/" + msgId)
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/channels/" + channelA + "/pins")
                        .header("Authorization", "Bearer " + alice.token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    private record UserSession(String userId, String token) {
    }

    private UserSession register(String email, String displayName) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email,
                                "password", "password123",
                                "displayName", displayName
                        ))))
                .andExpect(status().isCreated())
                .andReturn();
        JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
        return new UserSession(json.get("user").get("id").asText(), json.get("accessToken").asText());
    }

    private String createWorkspace(String token, String name, String slug) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/workspaces")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "slug", slug))))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("id").asText();
    }

    private void addWorkspaceMember(String ownerToken, String memberToken, String workspaceId) throws Exception {
        MvcResult inv = mockMvc.perform(post("/api/workspaces/" + workspaceId + "/invites")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"MEMBER\",\"maxUses\":5,\"expiresInHours\":24}"))
                .andExpect(status().isCreated())
                .andReturn();
        String inviteToken = objectMapper.readTree(inv.getResponse().getContentAsString()).get("token").asText();
        mockMvc.perform(post("/api/invites/" + inviteToken + "/accept")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk());
    }

    private String createChannel(String token, String workspaceId, String name) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/workspaces/" + workspaceId + "/channels")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("name", name, "kind", "PUBLIC"))))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("id").asText();
    }

    private void joinChannel(String token, String channelId) throws Exception {
        mockMvc.perform(post("/api/channels/" + channelId + "/join")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk());
    }

    private String sendMessage(
            String token,
            String channelId,
            String body,
            String parentId,
            List<String> mentionedUserIds
    ) throws Exception {
        java.util.LinkedHashMap<String, Object> payload = new java.util.LinkedHashMap<>();
        payload.put("clientMsgId", UUID.randomUUID().toString());
        payload.put("body", body);
        if (parentId != null) {
            payload.put("parentId", parentId);
        }
        if (mentionedUserIds != null) {
            payload.put("mentionedUserIds", mentionedUserIds);
        }
        MvcResult res = mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload)))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("id").asText();
    }
}
