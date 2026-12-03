package vn.chatwell.workspace;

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
class WorkspaceIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    @AfterEach
    void cleanUp() {
        jdbc.update("DELETE FROM invites");
        jdbc.update("DELETE FROM workspace_members");
        jdbc.update("DELETE FROM workspaces");
        jdbc.update("DELETE FROM refresh_tokens");
        jdbc.update("DELETE FROM users");
    }

    @Test
    void createWorkspaceAssignsOwnerAndEnforcesResourceAuthorization() throws Exception {
        String ownerToken = registerAndGetToken("owner@example.com", "Owner");
        String outsiderToken = registerAndGetToken("outsider@example.com", "Outsider");

        MvcResult createResult = mockMvc.perform(post("/api/workspaces")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Engineering",
                                  "slug": "eng-team"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.slug").value("eng-team"))
                .andExpect(jsonPath("$.role").value("OWNER"))
                .andReturn();

        String workspaceId = objectMapper.readTree(createResult.getResponse().getContentAsString())
                .get("id").asText();

        // Duplicate slug rejected
        mockMvc.perform(post("/api/workspaces")
                        .header("Authorization", "Bearer " + outsiderToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "name": "Clone",
                                  "slug": "eng-team"
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("WORKSPACE_SLUG_TAKEN"));

        // Outsider cannot view members or create invites
        mockMvc.perform(get("/api/workspaces/" + workspaceId + "/members")
                        .header("Authorization", "Bearer " + outsiderToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/workspaces/" + workspaceId + "/invites")
                        .header("Authorization", "Bearer " + outsiderToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "role": "MEMBER",
                                  "maxUses": 5,
                                  "expiresInHours": 24
                                }
                                """))
                .andExpect(status().isForbidden());

        // Owner sees workspace in list
        mockMvc.perform(get("/api/workspaces")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].slug").value("eng-team"))
                .andExpect(jsonPath("$[0].role").value("OWNER"));
    }

    @Test
    void inviteLifecycleRoleChangeAndSoftDelete() throws Exception {
        String ownerToken = registerAndGetToken("owner2@example.com", "Owner 2");
        String memberToken = registerAndGetToken("member@example.com", "Member");

        String workspaceId = createWorkspace(ownerToken, "Design", "design-team");

        // Owner creates invite for MEMBER
        MvcResult inviteRes = mockMvc.perform(post("/api/workspaces/" + workspaceId + "/invites")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "role": "MEMBER",
                                  "maxUses": 2,
                                  "expiresInHours": 24
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andReturn();

        JsonNode inviteJson = objectMapper.readTree(inviteRes.getResponse().getContentAsString());
        String inviteId = inviteJson.get("id").asText();
        String rawInviteToken = inviteJson.get("token").asText();

        // Member accepts invite
        mockMvc.perform(post("/api/invites/" + rawInviteToken + "/accept")
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.slug").value("design-team"))
                .andExpect(jsonPath("$.role").value("MEMBER"));

        // Member cannot create invite
        mockMvc.perform(post("/api/workspaces/" + workspaceId + "/invites")
                        .header("Authorization", "Bearer " + memberToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "role": "MEMBER",
                                  "maxUses": 1,
                                  "expiresInHours": 24
                                }
                                """))
                .andExpect(status().isForbidden());

        // Owner promotes member to ADMIN
        UUID memberUserId = jdbc.queryForObject(
                "SELECT id FROM users WHERE email = 'member@example.com'", UUID.class);

        mockMvc.perform(patch("/api/workspaces/" + workspaceId + "/members/" + memberUserId)
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"role\":\"ADMIN\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("ADMIN"));

        // Owner revokes invite -> new user cannot use it
        mockMvc.perform(delete("/api/workspaces/" + workspaceId + "/invites/" + inviteId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isNoContent());

        String lateUserToken = registerAndGetToken("late@example.com", "Late User");
        mockMvc.perform(post("/api/invites/" + rawInviteToken + "/accept")
                        .header("Authorization", "Bearer " + lateUserToken))
                .andExpect(status().isConflict());

        // Only OWNER can soft-delete workspace (ADMIN forbidden)
        mockMvc.perform(delete("/api/workspaces/" + workspaceId)
                        .header("Authorization", "Bearer " + memberToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(delete("/api/workspaces/" + workspaceId)
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/workspaces")
                        .header("Authorization", "Bearer " + ownerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void concurrentInviteAcceptWithMaxUsesOneAllowsExactlyOneWinner() throws Exception {
        String ownerToken = registerAndGetToken("race-owner@example.com", "Race Owner");
        String workspaceId = createWorkspace(ownerToken, "Hot Club", "hot-club");

        MvcResult inviteRes = mockMvc.perform(post("/api/workspaces/" + workspaceId + "/invites")
                        .header("Authorization", "Bearer " + ownerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "role": "MEMBER",
                                  "maxUses": 1,
                                  "expiresInHours": 24
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();

        String rawToken = objectMapper.readTree(inviteRes.getResponse().getContentAsString())
                .get("token").asText();

        int contenders = 10;
        List<String> contenderTokens = new ArrayList<>();
        for (int i = 0; i < contenders; i++) {
            contenderTokens.add(registerAndGetToken("user" + i + "@example.com", "User " + i));
        }

        CountDownLatch ready = new CountDownLatch(contenders);
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService pool = Executors.newFixedThreadPool(contenders);
        try {
            List<Future<Integer>> futures = new ArrayList<>();
            for (String token : contenderTokens) {
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    start.await();
                    return mockMvc.perform(post("/api/invites/" + rawToken + "/accept")
                                    .header("Authorization", "Bearer " + token))
                            .andReturn()
                            .getResponse()
                            .getStatus();
                }));
            }

            ready.await();
            start.countDown();

            int succeeded = 0;
            int conflicted = 0;
            for (Future<Integer> future : futures) {
                int statusCode = future.get();
                if (statusCode == 200) {
                    succeeded++;
                } else if (statusCode == 409) {
                    conflicted++;
                }
            }

            assertThat(succeeded).isEqualTo(1);
            assertThat(conflicted).isEqualTo(contenders - 1);
        } finally {
            pool.shutdownNow();
        }

        Integer usedCount = jdbc.queryForObject(
                "SELECT used_count FROM invites WHERE workspace_id = ?", Integer.class, UUID.fromString(workspaceId));
        Integer memberCount = jdbc.queryForObject(
                "SELECT count(*) FROM workspace_members WHERE workspace_id = ?", Integer.class, UUID.fromString(workspaceId));
        assertThat(usedCount).isEqualTo(1);
        assertThat(memberCount).isEqualTo(2); // owner + 1 winner
    }

    private String registerAndGetToken(String email, String displayName) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/auth/register")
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
        return objectMapper.readTree(result.getResponse().getContentAsString())
                .get("accessToken").asText();
    }

    private String createWorkspace(String token, String name, String slug) throws Exception {
        MvcResult result = mockMvc.perform(post("/api/workspaces")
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
        return objectMapper.readTree(result.getResponse().getContentAsString())
                .get("id").asText();
    }
}
