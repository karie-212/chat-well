package vn.chatwell;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;

@SpringBootTest
@Import(TestcontainersConfiguration.class)
class ChatWellApplicationTests {

    @Test
    void contextLoads() {
    }
}
