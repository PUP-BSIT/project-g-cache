package com.pomodify.backend.infrastructure.adapter.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pomodify.backend.application.port.out.AiGenerationPort;
import com.pomodify.backend.application.result.AiSuggestionResult;
import com.pomodify.backend.application.result.DualBlueprintResult;
import com.pomodify.backend.domain.model.ai.AiActivityBlueprint;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Qwen + RAG implementation of {@link AiGenerationPort}.
 * Calls an OpenAI-compatible local/self-hosted Qwen endpoint (e.g. llama.cpp, Ollama, vLLM)
 * and grounds every study blueprint and next-step suggestion with live encyclopedic context
 * from {@link TopicRagService}.
 */
@Component
@ConditionalOnExpression("${ai.enabled:false} && '${ai.provider:gemma}'.equalsIgnoreCase('qwen')")
public class QwenRagAiAdapter implements AiGenerationPort {
    private static final Logger logger = LoggerFactory.getLogger(QwenRagAiAdapter.class);

    private final TopicRagService topicRagService;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final String baseUrl;
    private final String modelName;
    private final AtomicInteger tipRotationCounter = new AtomicInteger(0);

    public QwenRagAiAdapter(
            TopicRagService topicRagService,
            ObjectMapper objectMapper,
            @Value("${ai.qwen.base-url:http://localhost:8081}") String baseUrl,
            @Value("${ai.qwen.model:/models/Qwen3-0.6B.Q4_K_M.gguf}") String modelName
    ) {
        this.topicRagService = topicRagService;
        this.objectMapper = objectMapper;
        this.baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        this.modelName = modelName;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
        logger.info("[QwenRagAiAdapter] Initialized with endpoint={}, model={}", this.baseUrl, this.modelName);
    }

    @Override
    public AiSuggestionResult predictNextStep(String activityTitle, List<String> pastNotes, List<String> currentTodos) {
        logger.info("[QwenRagAiAdapter] predictNextStep for '{}'", activityTitle);
        String ragContext = topicRagService.retrieveContext(activityTitle);

        StringBuilder notes = new StringBuilder();
        if (pastNotes != null && !pastNotes.isEmpty()) {
            int limit = Math.min(pastNotes.size(), 3);
            for (int i = 0; i < limit; i++) {
                String n = pastNotes.get(i);
                if (n != null && !n.isBlank()) {
                    notes.append("- ").append(truncate(n.trim(), 160)).append("\n");
                }
            }
        }
        String notesBlock = notes.isEmpty() ? "None yet." : notes.toString();

        Set<String> existingNormalized = new LinkedHashSet<>();
        StringBuilder todos = new StringBuilder();
        if (currentTodos != null && !currentTodos.isEmpty()) {
            for (String t : currentTodos) {
                if (t != null && !t.isBlank()) {
                    existingNormalized.add(normalizeTodo(t));
                    todos.append("- ").append(t.trim()).append("\n");
                }
            }
        }
        String todosBlock = todos.isEmpty() ? "None." : todos.toString();
        int existingCount = existingNormalized.size();

        String systemPrompt = "You are Pomodify's study coach. Return ONLY valid JSON with keys: "
                + "\"todos\" (array of exactly 3 brand-new, concise, actionable next tasks for this session), "
                + "\"tip\" (1 short practical study tip sentence), "
                + "and \"motivation_level\" (\"Low\", \"Med\", or \"High\"). "
                + "Every todo MUST be completely different from the existing todos.";

        String userPrompt = "Activity: " + activityTitle + "\n"
                + (ragContext.isBlank() ? "" : ragContext + "\n")
                + "Recent Notes:\n" + notesBlock + "\n"
                + "Already completed or listed todos (DO NOT repeat or paraphrase these):\n" + todosBlock + "\n"
                + "Suggest 3 NEW next-stage tasks (batch #" + (existingCount / 3 + 1) + ") and 1 helpful tip. Return JSON only.";

        try {
            String raw = callChatCompletion(systemPrompt, userPrompt, 360, 0.75);
            return parseSuggestionResponse(raw, activityTitle, existingNormalized, pastNotes, ragContext);
        } catch (Exception e) {
            logger.warn("[QwenRagAiAdapter] predictNextStep failed, returning grounded fallback: {}", e.getMessage());
            List<String> fallbackTodos = buildUniqueFallbackTodos(activityTitle, existingNormalized, ragContext, 3);
            String fallbackTip = pickFreshTip(activityTitle, pastNotes);
            return new AiSuggestionResult(
                    String.join("\n", fallbackTodos),
                    "Med",
                    true,
                    fallbackTip
            );
        }
    }

    @Override
    public AiActivityBlueprint generateBlueprint(String topic) {
        logger.info("[QwenRagAiAdapter] generateBlueprint for '{}'", topic);
        String ragContext = topicRagService.retrieveContext(topic);

        String systemPrompt = "You are Pomodify's study planner. Using the reference context, return ONLY valid JSON: "
                + "{\"activityTitle\":\"string\",\"activityDescription\":\"string\",\"focusMinutes\":25,"
                + "\"breakMinutes\":5,\"firstSessionNote\":\"Next: concrete first step\"}. "
                + "Use 25/5 or 50/10 for focusMinutes/breakMinutes.";

        String userPrompt = "Topic: " + topic + "\n"
                + (ragContext.isBlank() ? "" : ragContext + "\n")
                + "Create a concrete, domain-accurate Pomodoro study blueprint. Return JSON only.";

        try {
            String raw = callChatCompletion(systemPrompt, userPrompt, 350);
            return parseBlueprintResponse(raw, topic);
        } catch (Exception e) {
            logger.warn("[QwenRagAiAdapter] generateBlueprint failed for '{}': {}", topic, e.getMessage());
            return AiActivityBlueprint.createFallback(topic);
        }
    }

    @Override
    public DualBlueprintResult generateDualBlueprints(String topic, List<String> previousSuggestions) {
        logger.info("[QwenRagAiAdapter] generateDualBlueprints for '{}'", topic);
        String ragContext = topicRagService.retrieveContext(topic);

        StringBuilder avoid = new StringBuilder();
        if (previousSuggestions != null && !previousSuggestions.isEmpty()) {
            avoid.append("Avoid these previous titles: ").append(String.join(", ", previousSuggestions)).append("\n");
        }

        String systemPrompt = "You are Pomodify's study planner. Using the reference context, return ONLY valid JSON with keys "
                + "\"beginnerPlan\" and \"intermediatePlan\". Each plan MUST have: "
                + "\"level\" (\"Beginner\" or \"Intermediate\"), \"activityTitle\", \"activityDescription\", "
                + "\"focusMinutes\" (25 for Beginner, 50 for Intermediate), \"breakMinutes\" (5 or 10), "
                + "\"todos\" (array of exactly 3 specific domain tasks), and \"tipNote\".";

        String userPrompt = "Topic: " + topic + "\n"
                + (ragContext.isBlank() ? "" : ragContext + "\n")
                + avoid
                + "Use real subtopics from the reference to make the Beginner and Intermediate plans genuinely distinct. Return JSON only.";

        try {
            String raw = callChatCompletion(systemPrompt, userPrompt, 620);
            return parseDualBlueprintResponse(raw, topic);
        } catch (Exception e) {
            logger.warn("[QwenRagAiAdapter] generateDualBlueprints failed for '{}': {}", topic, e.getMessage());
            return createFallbackDualBlueprints(topic);
        }
    }

    protected String callChatCompletion(String systemPrompt, String userPrompt, int maxTokens) throws Exception {
        return callChatCompletion(systemPrompt, userPrompt, maxTokens, 0.4);
    }

    protected String callChatCompletion(String systemPrompt, String userPrompt, int maxTokens, double temperature) throws Exception {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("model", modelName);
        payload.put("temperature", temperature);
        payload.put("max_tokens", maxTokens);
        payload.put("response_format", Map.of("type", "json_object"));
        payload.put("chat_template_kwargs", Map.of("enable_thinking", false));
        payload.put("messages", List.of(
                Map.of("role", "system", "content", systemPrompt),
                Map.of("role", "user", "content", userPrompt)
        ));

        String body = objectMapper.writeValueAsString(payload);
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl + "/v1/chat/completions"))
                .timeout(Duration.ofSeconds(45))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

        HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
            throw new RuntimeException("Qwen endpoint HTTP " + resp.statusCode() + ": " + resp.body());
        }

        JsonNode root = objectMapper.readTree(resp.body());
        String content = root.path("choices").path(0).path("message").path("content").asText("");
        if (content.isBlank()) {
            throw new RuntimeException("Empty content from Qwen endpoint");
        }
        return content;
    }

    AiSuggestionResult parseSuggestionResponse(
            String rawOutput, String activityTitle, Set<String> existingNormalized, List<String> pastNotes, String ragContext
    ) throws Exception {
        JsonNode node = parseJsonObject(rawOutput);
        List<String> candidates = new ArrayList<>();

        JsonNode todosNode = node.path("todos");
        if (todosNode.isArray()) {
            for (JsonNode item : todosNode) {
                String t = cleanTodoLine(item.asText(""));
                if (!t.isBlank()) candidates.add(t);
            }
        }

        if (candidates.isEmpty()) {
            String suggestedNote = node.path("suggested_note").asText("").trim();
            if (!suggestedNote.isBlank()) {
                for (String line : suggestedNote.split("[\\r\\n]+")) {
                    String t = cleanTodoLine(line);
                    if (!t.isBlank()) candidates.add(t);
                }
            }
        }

        List<String> uniqueTodos = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>(existingNormalized);
        for (String c : candidates) {
            String norm = normalizeTodo(c);
            if (!norm.isBlank() && !seen.contains(norm)) {
                seen.add(norm);
                uniqueTodos.add(c);
                if (uniqueTodos.size() == 3) break;
            }
        }

        if (uniqueTodos.size() < 3) {
            List<String> topUp = buildUniqueFallbackTodos(activityTitle, seen, ragContext, 3 - uniqueTodos.size());
            uniqueTodos.addAll(topUp);
        }

        if (uniqueTodos.isEmpty()) {
            throw new IllegalArgumentException("No usable todos in Qwen response");
        }

        String tip = node.path("tip").asText("").trim();
        if (tip.isBlank()) {
            tip = node.path("tipNote").asText("").trim();
        }
        if (tip.isBlank() || isRepeatedTip(tip, pastNotes)) {
            tip = pickFreshTip(activityTitle, pastNotes);
        }

        String level = node.path("motivation_level").asText("Med").trim();
        if (level.isBlank()) level = "Med";

        return new AiSuggestionResult(String.join("\n", uniqueTodos), level, false, tip);
    }

    private boolean isRepeatedTip(String tip, List<String> pastNotes) {
        if (pastNotes == null || pastNotes.isEmpty()) return false;
        String normTip = normalizeTodo(tip.replaceFirst("(?i)^tip\\s*:\\s*", ""));
        if (normTip.isBlank()) return true;
        for (String note : pastNotes) {
            if (note != null && normalizeTodo(note).contains(normTip)) {
                return true;
            }
        }
        return false;
    }

    private String pickFreshTip(String activityTitle, List<String> pastNotes) {
        List<String> tips = List.of(
                "Focus on one concrete deliverable for " + activityTitle + " per cycle and test it before your break.",
                "Explain the trickiest part of " + activityTitle + " in your own words to lock in understanding.",
                "Timebox research to 5 minutes so most of your Pomodoro goes into hands-on practice.",
                "Write down one open question before each break so you can resume immediately without losing momentum.",
                "Review what worked best in your last cycle and simplify your next step."
        );
        int start = Math.abs(tipRotationCounter.getAndIncrement()) % tips.size();
        for (int i = 0; i < tips.size(); i++) {
            String candidate = tips.get((start + i) % tips.size());
            if (!isRepeatedTip(candidate, pastNotes)) {
                return candidate;
            }
        }
        return tips.get(start);
    }

    private String cleanTodoLine(String raw) {
        if (raw == null) return "";
        return raw.trim().replaceFirst("^(?:[-*•]|\\d+[.)])\\s*", "").trim();
    }

    private String normalizeTodo(String text) {
        if (text == null) return "";
        return text.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", " ").trim();
    }

    private List<String> buildUniqueFallbackTodos(String activityTitle, Set<String> seen, String ragContext, int needed) {
        List<String> pool = new ArrayList<>();
        if (ragContext != null && !ragContext.isBlank()) {
            for (String line : ragContext.split("[\\r\\n]+")) {
                if (line.startsWith("Key Subtopics:")) {
                    String sub = line.substring("Key Subtopics:".length()).trim();
                    for (String topic : sub.split(",")) {
                        String clean = topic.trim();
                        if (clean.length() >= 3 && clean.length() <= 60) {
                            pool.add("Explore " + clean + " in " + activityTitle);
                        }
                    }
                }
            }
        }
        pool.addAll(List.of(
                "Outline key requirements and edge cases for " + activityTitle,
                "Test your work with a concrete example or walkthrough",
                "Refine and simplify the trickiest part of " + activityTitle,
                "Compare two alternative approaches and note trade-offs",
                "Document key takeaways and open questions for next session",
                "Review progress against your main goal for " + activityTitle,
                "Identify one bottleneck and practice solving it step-by-step",
                "Summarize what you learned in 3 concise bullet points",
                "Create a quick self-check checklist before finishing"
        ));

        List<String> result = new ArrayList<>();
        for (String candidate : pool) {
            if (result.size() >= needed) break;
            String norm = normalizeTodo(candidate);
            if (!seen.contains(norm)) {
                seen.add(norm);
                result.add(candidate);
            }
        }
        return result;
    }

    AiActivityBlueprint parseBlueprintResponse(String rawOutput, String topic) throws Exception {
        JsonNode node = parseJsonObject(rawOutput);
        String title = node.path("activityTitle").asText("").trim();
        if (title.isBlank()) {
            throw new IllegalArgumentException("Missing activityTitle in Qwen response");
        }
        String description = node.path("activityDescription").asText("Focused study plan for " + topic).trim();
        int focusMinutes = clampInterval(node.path("focusMinutes").asInt(25), 25);
        int breakMinutes = clampInterval(node.path("breakMinutes").asInt(5), 5);
        String firstNote = node.path("firstSessionNote").asText("Next: Review core concepts of " + topic).trim();
        return new AiActivityBlueprint(title, description, focusMinutes, breakMinutes, firstNote);
    }

    DualBlueprintResult parseDualBlueprintResponse(String rawOutput, String topic) throws Exception {
        JsonNode root = parseJsonObject(rawOutput);
        DualBlueprintResult.BlueprintPlanResult beginner = parsePlanNode(root.path("beginnerPlan"), "Beginner", topic, 25, 5);
        DualBlueprintResult.BlueprintPlanResult intermediate = parsePlanNode(root.path("intermediatePlan"), "Intermediate", topic, 50, 10);
        return DualBlueprintResult.builder()
                .beginnerPlan(beginner)
                .intermediatePlan(intermediate)
                .isFallback(false)
                .build();
    }

    private DualBlueprintResult.BlueprintPlanResult parsePlanNode(
            JsonNode planNode, String defaultLevel, String topic, int defaultFocus, int defaultBreak
    ) {
        if (planNode == null || planNode.isMissingNode() || !planNode.isObject()) {
            throw new IllegalArgumentException("Missing " + defaultLevel + " plan object");
        }
        String title = planNode.path("activityTitle").asText("").trim();
        if (title.isBlank()) {
            throw new IllegalArgumentException("Missing activityTitle in " + defaultLevel + " plan");
        }
        String desc = planNode.path("activityDescription").asText("Focused " + defaultLevel.toLowerCase() + " plan for " + topic).trim();
        int focus = clampInterval(planNode.path("focusMinutes").asInt(defaultFocus), defaultFocus);
        int brk = clampInterval(planNode.path("breakMinutes").asInt(defaultBreak), defaultBreak);
        String tip = planNode.path("tipNote").asText("Stay consistent and review notes after each cycle.").trim();

        List<String> todos = new ArrayList<>();
        JsonNode todosNode = planNode.path("todos");
        if (todosNode.isArray()) {
            for (JsonNode item : todosNode) {
                String t = item.asText("").trim();
                if (!t.isBlank()) todos.add(t);
            }
        }
        if (todos.isEmpty()) {
            todos = List.of(
                    "Study core concepts of " + topic,
                    "Work through a guided exercise",
                    "Summarize key takeaways in session notes"
            );
        }

        return DualBlueprintResult.BlueprintPlanResult.builder()
                .level(planNode.path("level").asText(defaultLevel))
                .activityTitle(title)
                .activityDescription(desc)
                .focusMinutes(focus)
                .breakMinutes(brk)
                .todos(todos)
                .tipNote(tip)
                .build();
    }

    JsonNode parseJsonObject(String rawOutput) throws Exception {
        if (rawOutput == null || rawOutput.isBlank()) {
            throw new IllegalArgumentException("Empty AI response");
        }
        // Strip Qwen3 <think>...</think> blocks and markdown code fences
        String cleaned = rawOutput
                .replaceAll("(?s)<think>.*?</think>", "")
                .replaceAll("(?i)^\\s*```json\\s*", "")
                .replaceAll("^\\s*```\\s*", "")
                .replaceAll("\\s*```\\s*$", "")
                .trim();

        int firstBrace = cleaned.indexOf('{');
        int lastBrace = cleaned.lastIndexOf('}');
        if (firstBrace >= 0 && lastBrace > firstBrace) {
            cleaned = cleaned.substring(firstBrace, lastBrace + 1);
        }
        return objectMapper.readTree(cleaned);
    }

    private int clampInterval(int val, int fallback) {
        return (val >= 5 && val <= 90) ? val : fallback;
    }

    private String truncate(String text, int maxChars) {
        return text.length() <= maxChars ? text : text.substring(0, maxChars).trim() + "...";
    }

    private DualBlueprintResult createFallbackDualBlueprints(String topic) {
        return DualBlueprintResult.builder()
                .beginnerPlan(DualBlueprintResult.BlueprintPlanResult.builder()
                        .level("Beginner")
                        .activityTitle(topic + " - Foundations")
                        .activityDescription("Build a clear foundation in " + topic)
                        .focusMinutes(25)
                        .breakMinutes(5)
                        .todos(List.of(
                                "Review the core concepts of " + topic,
                                "Walk through a beginner example step by step",
                                "Write a short summary of key terms"
                        ))
                        .tipNote("Focus on understanding core ideas before moving fast.")
                        .build())
                .intermediatePlan(DualBlueprintResult.BlueprintPlanResult.builder()
                        .level("Intermediate")
                        .activityTitle(topic + " - Applied Mastery")
                        .activityDescription("Apply " + topic + " to deeper practical challenges")
                        .focusMinutes(50)
                        .breakMinutes(10)
                        .todos(List.of(
                                "Identify weak spots from prior sessions",
                                "Build or solve a realistic intermediate challenge",
                                "Document trade-offs and edge cases in your notes"
                        ))
                        .tipNote("Test yourself actively rather than passively rereading.")
                        .build())
                .isFallback(true)
                .build();
    }
}
