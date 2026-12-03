package vn.chatwell.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.stream.LongStream;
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
class MessageIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    @AfterEach
    void cleanUp() {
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
    void sendIdempotentEditSoftDeleteAndKeysetPagination() throws Exception {
        String ownerToken = registerAndGetToken("owner-m@example.com", "Owner");
        String memberToken = registerAndGetToken("member-m@example.com", "Member");
        String outsiderToken = registerAndGetToken("outsider-m@example.com", "Outsider");

        String workspaceId = createWorkspace(ownerToken, "Chat Space", "chat-space");
        addMemberViaInvite(ownerToken, memberToken, workspaceId);
        String channelId = createChannel(ownerToken, workspaceId, "general");

        mockMvc.perform(post("/api/channels/" + channelId + "/join")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk());

        // Outsider blocked from sending & reading
        mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + outsiderToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientMsgId\":\"out-1\",\"body\":\"hack\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + outsiderToken))
                .andExpect(status().isForbidden());

        // Send message 1
        MvcResult firstSend = mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientMsgId\":\"msg-key-1\",\"body\":\"Xin chào mọi người\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.seq").value(1))
                .andExpect(jsonPath("$.senderDisplayName").value("Member"))
                .andReturn();
        String msg1Id = objectMapper.readTree(firstSend.getResponse().getContentAsString()).get("id").asText();

        // Idempotent replay returns exact same id and seq=1 without advancing last_seq
        mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientMsgId\":\"msg-key-1\",\"body\":\"Xin chào mọi người\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(msg1Id))
                .andExpect(jsonPath("$.seq").value(1));

        // Send 4 more messages -> seq 2..5
        for (int i = 2; i <= 5; i++) {
            mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                            .header("Authorization", "Bearer " + ownerToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"clientMsgId\":\"owner-key-" + i + "\",\"body\":\"Tin nhắn " + i + "\"}"))
                    .andExpect(status().isCreated())
                    .andExpect(jsonPath("$.seq").value(i));
        }

        // Latest page limit=2 -> returns seq 4, 5 in ascending order with hasMore=true
        mockMvc.perform(get("/api/channels/" + channelId + "/messages?limit=2")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(2))
                .andExpect(jsonPath("$.items[0].seq").value(4))
                .andExpect(jsonPath("$.items[1].seq").value(5))
                .andExpect(jsonPath("$.hasMore").value(true))
                .andExpect(jsonPath("$.nextBeforeSeq").value(4));

        // Older page beforeSeq=4&limit=2 -> returns seq 2, 3
        mockMvc.perform(get("/api/channels/" + channelId + "/messages?beforeSeq=4&limit=2")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].seq").value(2))
                .andExpect(jsonPath("$.items[1].seq").value(3))
                .andExpect(jsonPath("$.hasMore").value(true));

        // Forward sync afterSeq=2&limit=10 -> returns seq 3, 4, 5
        mockMvc.perform(get("/api/channels/" + channelId + "/messages?afterSeq=2&limit=10")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(3))
                .andExpect(jsonPath("$.items[0].seq").value(3))
                .andExpect(jsonPath("$.items[2].seq").value(5))
                .andExpect(jsonPath("$.hasMore").value(false));

        // Owner cannot edit member's message; member can edit their own
        mockMvc.perform(patch("/api/messages/" + msg1Id)
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"hijack\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/messages/" + msg1Id)
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"Xin chào (đã sửa)\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.body").value("Xin chào (đã sửa)"))
                .andExpect(jsonPath("$.editedAt").isNotEmpty());

        // Workspace OWNER can moderate-delete member's message; soft delete clears body & keeps seq
        mockMvc.perform(delete("/api/messages/" + msg1Id)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.seq").value(1))
                .andExpect(jsonPath("$.body").value(""))
                .andExpect(jsonPath("$.deletedAt").isNotEmpty());

        // Cannot edit soft-deleted message
        mockMvc.perform(patch("/api/messages/" + msg1Id)
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"revive\"}"))
                .andExpect(status().isConflict());

        // Archived channel blocks new sends but allows reading history
        mockMvc.perform(post("/api/channels/" + channelId + "/archive")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isNoContent());

        mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientMsgId\":\"after-archive\",\"body\":\"blocked\"}"))
                .andExpect(status().isConflict());

        mockMvc.perform(get("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(5));
    }

    @Test
    void fiftyConcurrentSendsProduceContiguousSeqWithoutGapsOrDuplicates() throws Exception {
        String ownerToken = registerAndGetToken("seq-owner@example.com", "Seq Owner");
        String workspaceId = createWorkspace(ownerToken, "Seq WS", "seq-ws");
        String channelId = createChannel(ownerToken, workspaceId, "hot-channel");

        int threads = 50;
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(threads);

        try {
            List<Future<Long>> futures = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                final int idx = i;
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    start.await();
                    MvcResult res = mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                                    .header("Authorization", "Bearer " + ownerToken)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content("""
                                            {
                                              "clientMsgId": "concurrent-%d",
                                              "body": "Message #%d"
                                            }
                                            """.formatted(idx, idx)))
                            .andExpect(status().isCreated())
                            .andReturn();
                    JsonNode json = objectMapper.readTree(res.getResponse().getContentAsString());
                    return json.get("seq").asLong();
                }));
            }

            ready.await();
            start.countDown();

            List<Long> returnedSeqs = new ArrayList<>();
            for (Future<Long> future : futures) {
                returnedSeqs.add(future.get());
            }

            List<Long> expected = LongStream.rangeClosed(1, threads).boxed().toList();
            assertThat(returnedSeqs).containsExactlyInAnyOrderElementsOf(expected);
        } finally {
            pool.shutdownNow();
        }

        List<Long> dbSeqs = jdbc.queryForList(
                "SELECT seq FROM messages WHERE channel_id = ? ORDER BY seq ASC",
                Long.class,
                UUID.fromString(channelId)
        );
        Long lastSeq = jdbc.queryForObject(
                "SELECT last_seq FROM channels WHERE id = ?",
                Long.class,
                UUID.fromString(channelId)
        );

        assertThat(dbSeqs).containsExactlyElementsOf(LongStream.rangeClosed(1, threads).boxed().toList());
        assertThat(lastSeq).isEqualTo(threads);
    }

    private String registerAndGetToken(String email, String displayName) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "%s",
                                  "password": "password123",
                                  "displayName": "%s"
                                }
                                """.formatted(email, displayName)))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("accessToken").asText();
    }

    private String createWorkspace(String token, String name, String slug) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/workspaces")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "%s",
                                  "slug": "%s"
                                }
                                """.formatted(name, slug)))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("id").asText();
    }

    private void addMemberViaInvite(String ownerToken, String memberToken, String workspaceId) throws Exception {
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
                        .content("""
                                {
                                  "name": "%s",
                                  "kind": "PUBLIC"
                                }
                                """.formatted(name)))
                .andExpect(status().isCreated())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).get("id").asText();
    }
}
