package vn.chatwell.channel;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import vn.chatwell.TestcontainersConfiguration;
import vn.chatwell.shared.domain.DomainException;

@SpringBootTest
@AutoConfigureMockMvc
@Import(TestcontainersConfiguration.class)
class ChannelIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private ChannelAccessGuard channelAccessGuard;

    @Autowired
    private StringRedisTemplate redisTemplate;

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
        var keys = redisTemplate.keys("chatwell:slowmode:*");
        if (keys != null && !keys.isEmpty()) {
            redisTemplate.delete(keys);
        }
    }

    @Test
    void createJoinInviteLeaveAndArchiveChannelsWithGuardChecks() throws Exception {
        String ownerToken = registerAndGetToken("owner@example.com", "Owner");
        String memberToken = registerAndGetToken("member@example.com", "Member");
        String outsiderToken = registerAndGetToken("outsider@example.com", "Outsider");

        String workspaceId = createWorkspace(ownerToken, "Core Team", "core-team");
        addMemberViaInvite(ownerToken, memberToken, workspaceId);

        UUID ownerId = findUserId("owner@example.com");
        UUID memberId = findUserId("member@example.com");

        // Owner creates PUBLIC channel
        MvcResult publicRes = mockMvc.perform(post("/api/workspaces/" + workspaceId + "/channels")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "General",
                                  "kind": "PUBLIC"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("General"))
                .andExpect(jsonPath("$.kind").value("PUBLIC"))
                .andExpect(jsonPath("$.joined").value(true))
                .andReturn();
        String publicId = objectMapper.readTree(publicRes.getResponse().getContentAsString()).get("id").asText();

        // Duplicate name ignoring case rejected
        mockMvc.perform(post("/api/workspaces/" + workspaceId + "/channels")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "general",
                                  "kind": "PRIVATE"
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CHANNEL_NAME_TAKEN"));

        // Owner creates PRIVATE channel
        MvcResult privateRes = mockMvc.perform(post("/api/workspaces/" + workspaceId + "/channels")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Secret",
                                  "kind": "PRIVATE"
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();
        String privateId = objectMapper.readTree(privateRes.getResponse().getContentAsString()).get("id").asText();

        // Member sees PUBLIC (joined=false) but NOT PRIVATE in listing
        mockMvc.perform(get("/api/workspaces/" + workspaceId + "/channels")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(publicId))
                .andExpect(jsonPath("$[0].joined").value(false));

        // Guard rejects member accessing PRIVATE before invite
        assertThatThrownBy(() -> channelAccessGuard.requireCanAccess(memberId, UUID.fromString(privateId)))
                .isInstanceOf(DomainException.class);

        // Member cannot self-join PRIVATE, can join PUBLIC
        mockMvc.perform(post("/api/channels/" + privateId + "/join")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/channels/" + publicId + "/join")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.joined").value(true));

        // Outsider cannot join PUBLIC
        mockMvc.perform(post("/api/channels/" + publicId + "/join")
                        .header("Authorization", "Bearer " + outsiderToken))
                .andExpect(status().isForbidden());

        // Owner invites member into PRIVATE
        mockMvc.perform(post("/api/channels/" + privateId + "/members")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"userId\":\"" + memberId + "\"}"))
                .andExpect(status().isNoContent());

        // Guard now allows member accessing & sending in PRIVATE
        assertThat(channelAccessGuard.requireCanSend(memberId, UUID.fromString(privateId)).getId())
                .isEqualTo(UUID.fromString(privateId));

        // Member cannot archive, owner can archive -> guard blocks sending after archive
        mockMvc.perform(post("/api/channels/" + privateId + "/archive")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/channels/" + privateId + "/archive")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isNoContent());

        assertThat(channelAccessGuard.requireCanAccess(ownerId, UUID.fromString(privateId)).getArchivedAt())
                .isNotNull();
        assertThatThrownBy(() -> channelAccessGuard.requireCanSend(ownerId, UUID.fromString(privateId)))
                .isInstanceOf(DomainException.class);

        // Member leaves PUBLIC channel
        mockMvc.perform(delete("/api/channels/" + publicId + "/members/me")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isNoContent());

        assertThatThrownBy(() -> channelAccessGuard.requireCanAccess(memberId, UUID.fromString(publicId)))
                .isInstanceOf(DomainException.class);
    }

    @Test
    void dmChannelIsUniquePerUserPairAndCannotBeLeft() throws Exception {
        String aliceToken = registerAndGetToken("alice-dm@example.com", "Alice");
        String bobToken = registerAndGetToken("bob-dm@example.com", "Bob");

        String workspaceId = createWorkspace(aliceToken, "DM Space", "dm-space");
        addMemberViaInvite(aliceToken, bobToken, workspaceId);

        UUID aliceId = findUserId("alice-dm@example.com");
        UUID bobId = findUserId("bob-dm@example.com");

        // Alice opens DM with Bob
        MvcResult firstDm = mockMvc.perform(post("/api/workspaces/" + workspaceId + "/dm")
                        .header("Authorization", "Bearer " + aliceToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetUserId\":\"" + bobId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.kind").value("DM"))
                .andExpect(jsonPath("$.dmPeer.userId").value(bobId.toString()))
                .andReturn();
        String firstDmId = objectMapper.readTree(firstDm.getResponse().getContentAsString()).get("id").asText();

        // Bob opens DM with Alice -> must return the exact same channelId
        MvcResult secondDm = mockMvc.perform(post("/api/workspaces/" + workspaceId + "/dm")
                        .header("Authorization", "Bearer " + bobToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetUserId\":\"" + aliceId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(firstDmId))
                .andExpect(jsonPath("$.dmPeer.userId").value(aliceId.toString()))
                .andReturn();
        assertThat(objectMapper.readTree(secondDm.getResponse().getContentAsString()).get("id").asText())
                .isEqualTo(firstDmId);

        // Cannot DM self
        mockMvc.perform(post("/api/workspaces/" + workspaceId + "/dm")
                        .header("Authorization", "Bearer " + aliceToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetUserId\":\"" + aliceId + "\"}"))
                .andExpect(status().isBadRequest());

        // Cannot leave DM
        mockMvc.perform(delete("/api/channels/" + firstDmId + "/members/me")
                        .header("Authorization", "Bearer " + aliceToken))
                .andExpect(status().isBadRequest());
    }

    @Test
    void channelSettingsNotificationLevelsMarkUnreadAndSlowmodeWorkEndToEnd() throws Exception {
        String ownerToken = registerAndGetToken("ux-owner@example.com", "Owner");
        String memberToken = registerAndGetToken("ux-member@example.com", "Member");
        String workspaceId = createWorkspace(ownerToken, "UX Space", "ux-space");
        addMemberViaInvite(ownerToken, memberToken, workspaceId);

        MvcResult createdRes = mockMvc.perform(post("/api/workspaces/" + workspaceId + "/channels")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Engineering",
                                  "kind": "PUBLIC",
                                  "category": "Kỹ thuật",
                                  "topic": "Trao đổi kỹ thuật"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.category").value("Kỹ thuật"))
                .andExpect(jsonPath("$.topic").value("Trao đổi kỹ thuật"))
                .andExpect(jsonPath("$.slowmodeSeconds").value(0))
                .andExpect(jsonPath("$.notificationLevel").value("ALL"))
                .andReturn();
        String channelId = objectMapper.readTree(createdRes.getResponse().getContentAsString()).get("id").asText();

        mockMvc.perform(post("/api/channels/" + channelId + "/join")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk());

        // Member cannot edit channel settings; Owner can
        mockMvc.perform(patch("/api/channels/" + channelId)
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"category\":\"Chung\",\"topic\":\"Mới\",\"slowmodeSeconds\":15}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/channels/" + channelId)
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"category\":\"Chung\",\"topic\":\"Hỏi đáp\",\"slowmodeSeconds\":15}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.category").value("Chung"))
                .andExpect(jsonPath("$.topic").value("Hỏi đáp"))
                .andExpect(jsonPath("$.slowmodeSeconds").value(15));

        // Member updates notification level to MENTIONS_ONLY then NONE
        mockMvc.perform(patch("/api/channels/" + channelId + "/notifications")
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"level\":\"MENTIONS_ONLY\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.notificationLevel").value("MENTIONS_ONLY"));

        // Slowmode: Member's 1st message succeeds, retry with same clientMsgId succeeds (idempotent), 2nd message gets 429
        mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientMsgId\":\"sm-1\",\"body\":\"First\"}"))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientMsgId\":\"sm-1\",\"body\":\"First\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientMsgId\":\"sm-2\",\"body\":\"Too fast\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("SLOWMODE_ACTIVE"));

        // Owner bypasses slowmode
        mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientMsgId\":\"owner-1\",\"body\":\"Mod 1\"}"))
                .andExpect(status().isCreated());
        mockMvc.perform(post("/api/channels/" + channelId + "/messages")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clientMsgId\":\"owner-2\",\"body\":\"Mod 2\"}"))
                .andExpect(status().isCreated());

        // Mark unread from seq 2 -> lastReadSeq=1, unreadCount=2 (out of 3 messages)
        mockMvc.perform(post("/api/channels/" + channelId + "/unread")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"fromSeq\":2}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.lastReadSeq").value(1))
                .andExpect(jsonPath("$.unreadCount").value(2));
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

    private UUID findUserId(String email) {
        return jdbc.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, email);
    }
}
