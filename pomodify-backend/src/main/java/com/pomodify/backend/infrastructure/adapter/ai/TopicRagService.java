package com.pomodify.backend.infrastructure.adapter.ai;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Lightweight encyclopedic RAG retriever backed by Wikipedia's MediaWiki + REST APIs.
 * Supplies broad, domain-accurate definitions and real syllabus subtopics for any user study topic,
 * budgeted tightly so small-context local LLMs (e.g. Qwen3 with 2048 ctx) stay fast and grounded.
 */
@Service
public class TopicRagService {
    private static final Logger logger = LoggerFactory.getLogger(TopicRagService.class);
    private static final String USER_AGENT = "PomodifyRAG/2.0 (https://pomodify.site)";
    private static final int MAX_CACHE_SIZE = 256;
    private static final int MAX_SUMMARY_CHARS = 420;
    private static final int MAX_SECTIONS = 8;

    private static final Set<String> IGNORED_SECTIONS = Set.of(
            "see also", "references", "external links", "further reading",
            "notes", "bibliography", "sources", "citations", "footnotes", "gallery"
    );

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final boolean ragEnabled;

    private final Map<String, String> cache = new LinkedHashMap<>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, String> eldest) {
            return size() > MAX_CACHE_SIZE;
        }
    };

    public TopicRagService(
            ObjectMapper objectMapper,
            @Value("${ai.rag.enabled:true}") boolean ragEnabled
    ) {
        this.objectMapper = objectMapper;
        this.ragEnabled = ragEnabled;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(4))
                .followRedirects(HttpClient.Redirect.NORMAL)
                .build();
    }

    /**
     * Retrieves a compact, grounded knowledge snippet (overview + key subtopics) for any topic.
     * Returns an empty string if RAG is disabled or retrieval fails.
     */
    public String retrieveContext(String topic) {
        if (!ragEnabled || topic == null || topic.isBlank()) {
            return "";
        }
        String normalizedKey = topic.trim().toLowerCase(Locale.ROOT);
        synchronized (cache) {
            String cached = cache.get(normalizedKey);
            if (cached != null) {
                return cached;
            }
        }

        try {
            String pageTitle = searchTopTitle(topic.trim());
            if (pageTitle == null || pageTitle.isBlank()) {
                return "";
            }

            String summary = fetchSummary(pageTitle);
            List<String> sections = fetchKeySections(pageTitle);

            StringBuilder context = new StringBuilder();
            context.append("Topic Reference (").append(pageTitle).append("):\n");
            if (summary != null && !summary.isBlank()) {
                context.append(truncate(summary, MAX_SUMMARY_CHARS)).append("\n");
            }
            if (!sections.isEmpty()) {
                context.append("Key Subtopics: ").append(String.join(", ", sections));
            }

            String result = context.toString().trim();
            synchronized (cache) {
                cache.put(normalizedKey, result);
            }
            logger.info("[TopicRagService] Retrieved {} chars of RAG context for '{}' (article: '{}')",
                    result.length(), topic, pageTitle);
            return result;
        } catch (Exception e) {
            logger.warn("[TopicRagService] RAG retrieval skipped for '{}': {}", topic, e.getMessage());
            return "";
        }
    }

    private String searchTopTitle(String query) throws Exception {
        String encoded = URLEncoder.encode(query, StandardCharsets.UTF_8);
        String url = "https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch="
                + encoded + "&srlimit=1&format=json";
        String body = get(url);
        if (body == null) return null;

        JsonNode results = objectMapper.readTree(body).path("query").path("search");
        if (results.isArray() && !results.isEmpty()) {
            return results.get(0).path("title").asText(null);
        }
        return null;
    }

    private String fetchSummary(String title) throws Exception {
        String encoded = URLEncoder.encode(title.replace(' ', '_'), StandardCharsets.UTF_8)
                .replace("+", "%20");
        String url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + encoded;
        String body = get(url);
        if (body == null) return null;

        JsonNode root = objectMapper.readTree(body);
        String extract = root.path("extract").asText("");
        return extract.replaceAll("\\s+", " ").trim();
    }

    private List<String> fetchKeySections(String title) throws Exception {
        String encoded = URLEncoder.encode(title, StandardCharsets.UTF_8);
        String url = "https://en.wikipedia.org/w/api.php?action=parse&page="
                + encoded + "&prop=sections&format=json";
        String body = get(url);
        if (body == null) return List.of();

        JsonNode sectionsNode = objectMapper.readTree(body).path("parse").path("sections");
        List<String> out = new ArrayList<>();
        if (sectionsNode.isArray()) {
            for (JsonNode s : sectionsNode) {
                if (out.size() >= MAX_SECTIONS) break;
                String line = s.path("line").asText("").replaceAll("<[^>]+>", "").trim();
                int toclevel = s.path("toclevel").asInt(1);
                if (line.isBlank() || toclevel > 2) continue;
                if (IGNORED_SECTIONS.contains(line.toLowerCase(Locale.ROOT))) continue;
                out.add(line);
            }
        }
        return out;
    }

    private String get(String url) throws Exception {
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofSeconds(5))
                .header("User-Agent", USER_AGENT)
                .header("Accept", "application/json")
                .GET()
                .build();
        HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
            return resp.body();
        }
        return null;
    }

    private String truncate(String text, int maxChars) {
        if (text.length() <= maxChars) return text;
        int cut = text.lastIndexOf('.', maxChars);
        if (cut > maxChars / 2) {
            return text.substring(0, cut + 1);
        }
        return text.substring(0, maxChars).trim() + "...";
    }
}
