package vn.chatwell.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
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
class AuthIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbc;

    @BeforeEach
    void cleanUp() {
        jdbc.update("DELETE FROM refresh_tokens");
        jdbc.update("DELETE FROM users");
    }

    @Test
    void registerLoginAndAccessProtectedMeEndpoint() throws Exception {
        MvcResult regResult = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "Alice@Example.com",
                                  "password": "password123",
                                  "displayName": "Alice"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(cookie().exists("refresh_token"))
                .andExpect(cookie().httpOnly("refresh_token", true))
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andExpect(jsonPath("$.user.email").value("alice@example.com"))
                .andExpect(jsonPath("$.user.displayName").value("Alice"))
                .andReturn();

        JsonNode regJson = objectMapper.readTree(regResult.getResponse().getContentAsString());
        String accessToken = regJson.get("accessToken").asText();

        mockMvc.perform(get("/api/auth/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));

        mockMvc.perform(get("/api/auth/me")
                        .header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("alice@example.com"))
                .andExpect(jsonPath("$.role").value("USER"));
    }

    @Test
    void rejectsDuplicateEmailIgnoringCase() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "bob@example.com",
                                  "password": "password123",
                                  "displayName": "Bob"
                                }
                                """))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "BOB@example.com",
                                  "password": "password123",
                                  "displayName": "Bob 2"
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("EMAIL_ALREADY_EXISTS"));
    }

    @Test
    void rejectsWrongPasswordAndLockedUser() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "carol@example.com",
                                  "password": "password123",
                                  "displayName": "Carol"
                                }
                                """))
                .andExpect(status().isCreated());

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "carol@example.com",
                                  "password": "wrong-password"
                                }
                                """))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));

        jdbc.update("UPDATE users SET status = 'LOCKED' WHERE email = 'carol@example.com'");

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "carol@example.com",
                                  "password": "password123"
                                }
                                """))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("USER_LOCKED"));
    }

    @Test
    void rotatesRefreshTokenAndRevokesEntireFamilyOnReuse() throws Exception {
        MvcResult loginResult = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "dave@example.com",
                                  "password": "password123",
                                  "displayName": "Dave"
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();

        Cookie firstCookie = loginResult.getResponse().getCookie("refresh_token");
        assertThat(firstCookie).isNotNull();

        MvcResult refreshResult = mockMvc.perform(post("/api/auth/refresh")
                        .cookie(firstCookie))
                .andExpect(status().isOk())
                .andExpect(cookie().exists("refresh_token"))
                .andExpect(jsonPath("$.accessToken").isNotEmpty())
                .andReturn();

        Cookie secondCookie = refreshResult.getResponse().getCookie("refresh_token");
        assertThat(secondCookie).isNotNull();
        assertThat(secondCookie.getValue()).isNotEqualTo(firstCookie.getValue());

        // Reuse old token -> must fail with 401 and revoke the whole family
        mockMvc.perform(post("/api/auth/refresh")
                        .cookie(firstCookie))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("REFRESH_TOKEN_REUSED"));

        // Even the newly rotated token in the same family is now revoked
        mockMvc.perform(post("/api/auth/refresh")
                        .cookie(secondCookie))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void logoutRevokesFamilyAndClearsCookie() throws Exception {
        MvcResult regResult = mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "eve@example.com",
                                  "password": "password123",
                                  "displayName": "Eve"
                                }
                                """))
                .andExpect(status().isCreated())
                .andReturn();

        Cookie refreshCookie = regResult.getResponse().getCookie("refresh_token");
        assertThat(refreshCookie).isNotNull();

        mockMvc.perform(post("/api/auth/logout")
                        .cookie(refreshCookie))
                .andExpect(status().isNoContent())
                .andExpect(cookie().maxAge("refresh_token", 0))
                .andExpect(cookie().maxAge("remember_me", 0));

        mockMvc.perform(post("/api/auth/refresh")
                        .cookie(refreshCookie))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void loginRememberMeControlsPersistentVsSessionCookiesAcrossRefresh() throws Exception {
        mockMvc.perform(post("/api/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "frank@example.com",
                                  "password": "password123",
                                  "displayName": "Frank"
                                }
                                """))
                .andExpect(status().isCreated());

        // rememberMe = false -> session cookie (maxAge = -1) and clears remember_me
        MvcResult sessionLogin = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "frank@example.com",
                                  "password": "password123",
                                  "rememberMe": false
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(cookie().maxAge("refresh_token", -1))
                .andExpect(cookie().maxAge("remember_me", 0))
                .andReturn();

        Cookie sessionRefreshCookie = sessionLogin.getResponse().getCookie("refresh_token");
        assertThat(sessionRefreshCookie).isNotNull();

        mockMvc.perform(post("/api/auth/refresh")
                        .cookie(sessionRefreshCookie))
                .andExpect(status().isOk())
                .andExpect(cookie().maxAge("refresh_token", -1))
                .andExpect(cookie().maxAge("remember_me", 0));

        // rememberMe = true -> persistent cookies (maxAge > 0), preserved on refresh
        MvcResult persistentLogin = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "email": "frank@example.com",
                                  "password": "password123",
                                  "rememberMe": true
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(cookie().value("remember_me", "1"))
                .andExpect(cookie().httpOnly("remember_me", true))
                .andReturn();

        Cookie persistentRefreshCookie = persistentLogin.getResponse().getCookie("refresh_token");
        Cookie rememberCookie = persistentLogin.getResponse().getCookie("remember_me");
        assertThat(persistentRefreshCookie).isNotNull();
        assertThat(persistentRefreshCookie.getMaxAge()).isGreaterThan(0);
        assertThat(rememberCookie).isNotNull();
        assertThat(rememberCookie.getMaxAge()).isGreaterThan(0);

        MvcResult persistentRefresh = mockMvc.perform(post("/api/auth/refresh")
                        .cookie(persistentRefreshCookie, rememberCookie))
                .andExpect(status().isOk())
                .andExpect(cookie().value("remember_me", "1"))
                .andReturn();

        Cookie rotatedRefreshCookie = persistentRefresh.getResponse().getCookie("refresh_token");
        assertThat(rotatedRefreshCookie).isNotNull();
        assertThat(rotatedRefreshCookie.getMaxAge()).isGreaterThan(0);
    }
}
