package com.pomodify.backend.infrastructure.adapter.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.pomodify.backend.application.result.AiSuggestionResult;
import com.pomodify.backend.application.result.DualBlueprintResult;
import com.pomodify.backend.domain.model.ai.AiActivityBlueprint;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class QwenRagAiAdapterTest {

    private final ObjectMapper objectMapper = new ObjectMapper();

    @Test
    void parseDualBlueprintResponse_stripsThinkTagsAndParsesJson() throws Exception {
        TopicRagService ragService = mock(TopicRagService.class);
        QwenRagAiAdapter adapter = new QwenRagAiAdapter(ragService, objectMapper, "http://localhost:8081", "qwen3");

        String raw = """
                <think>Let me plan Organic Chemistry using the Wikipedia subtopics...</think>
                ```json
                {
                  "beginnerPlan": {
                    "level": "Beginner",
                    "activityTitle": "Organic Chemistry Basics",
                    "activityDescription": "Master hydrocarbons and functional groups",
                    "focusMinutes": 25,
                    "breakMinutes": 5,
                    "todos": [
                      "Learn IUPAC alkane naming rules",
                      "Identify 6 common functional groups",
                      "Draw structural isomers for C5H12"
                    ],
                    "tipNote": "Sketch molecules on paper to lock in spatial patterns."
                  },
                  "intermediatePlan": {
                    "level": "Intermediate",
                    "activityTitle": "Reaction Mechanisms Lab",
                    "activityDescription": "Practice SN1, SN2, E1, and E2 pathways",
                    "focusMinutes": 50,
                    "breakMinutes": 10,
                    "todos": [
                      "Compare SN1 vs SN2 stereochemistry",
                      "Predict products for 10 substitution reactions",
                      "Map elimination competing pathways"
                    ],
                    "tipNote": "Track electron flow arrows carefully on every step."
                  }
                }
                ```
                """;

        DualBlueprintResult result = adapter.parseDualBlueprintResponse(raw, "Organic Chemistry");

        assertFalse(result.isFallback());
        assertEquals("Organic Chemistry Basics", result.beginnerPlan().activityTitle());
        assertEquals(25, result.beginnerPlan().focusMinutes());
        assertEquals(3, result.beginnerPlan().todos().size());
        assertEquals("Reaction Mechanisms Lab", result.intermediatePlan().activityTitle());
        assertEquals(50, result.intermediatePlan().focusMinutes());
    }

    @Test
    void generateBlueprint_injectsRagContextAndParsesValidResponse() {
        TopicRagService ragService = mock(TopicRagService.class);
        when(ragService.retrieveContext("Kubernetes"))
                .thenReturn("Topic Reference (Kubernetes):\nContainer orchestration system.\nKey Subtopics: Pods, Services, Deployments");

        QwenRagAiAdapter adapter = new QwenRagAiAdapter(ragService, objectMapper, "http://localhost:8081", "qwen3") {
            @Override
            protected String callChatCompletion(String systemPrompt, String userPrompt, int maxTokens) {
                assertTrue(userPrompt.contains("Topic Reference (Kubernetes)"));
                assertTrue(userPrompt.contains("Pods, Services, Deployments"));
                return """
                        {
                          "activityTitle": "Kubernetes Core Architecture",
                          "activityDescription": "Understand Pods, Services, and Deployments",
                          "focusMinutes": 25,
                          "breakMinutes": 5,
                          "firstSessionNote": "Next: Deploy a local Pod and inspect it with kubectl"
                        }
                        """;
            }
        };

        AiActivityBlueprint bp = adapter.generateBlueprint("Kubernetes");
        assertEquals("Kubernetes Core Architecture", bp.activityTitle());
        assertEquals(25, bp.focusMinutes());
        assertEquals("Next: Deploy a local Pod and inspect it with kubectl", bp.firstSessionNote());
    }

    @Test
    void predictNextStep_parsesTodosAndTipAndDeduplicatesExistingTodos() {
        TopicRagService ragService = mock(TopicRagService.class);
        when(ragService.retrieveContext("Designing your first object"))
                .thenReturn("Topic Reference (Design):\nDesign process overview.\nKey Subtopics: Prototyping, Usability, Iteration");

        QwenRagAiAdapter adapter = new QwenRagAiAdapter(ragService, objectMapper, "http://localhost:8081", "qwen3") {
            @Override
            protected String callChatCompletion(String systemPrompt, String userPrompt, int maxTokens, double temperature) {
                return """
                        {
                          "todos": [
                            "Create a simple object",
                            "Sketch two alternate layouts on paper",
                            "Test usability with a quick checklist"
                          ],
                          "tip": "Prototype fast before refining visual details.",
                          "motivation_level": "High"
                        }
                        """;
            }
        };

        AiSuggestionResult result = adapter.predictNextStep(
                "Designing your first object",
                List.of(),
                List.of("Create a simple object", "Include a clear purpose and layout", "Keep your object small and easy to use")
        );

        assertFalse(result.isFallback());
        String[] lines = result.getSuggestedNote().split("\n");
        assertEquals(3, lines.length);
        for (String line : lines) {
            assertNotEquals("Create a simple object", line);
        }
        assertEquals("Prototype fast before refining visual details.", result.getSuggestedTip());
        assertEquals("High", result.getMotivationLevel());
    }

    @Test
    void predictNextStep_parsesJsonAndFallsBackGracefullyOnError() {
        TopicRagService ragService = mock(TopicRagService.class);
        when(ragService.retrieveContext("Microeconomics")).thenReturn("");

        QwenRagAiAdapter failingAdapter = new QwenRagAiAdapter(ragService, objectMapper, "http://localhost:1", "qwen3") {
            @Override
            protected String callChatCompletion(String systemPrompt, String userPrompt, int maxTokens, double temperature) {
                throw new RuntimeException("Connection refused");
            }
        };

        AiSuggestionResult fallback = failingAdapter.predictNextStep("Microeconomics", List.of("Read chapter 1"), List.of());
        assertTrue(fallback.isFallback());
        assertEquals(3, fallback.getSuggestedNote().split("\n").length);
        assertTrue(fallback.getSuggestedNote().contains("Microeconomics"));
        assertNotNull(fallback.getSuggestedTip());
        assertFalse(fallback.getSuggestedTip().isBlank());
    }
}
