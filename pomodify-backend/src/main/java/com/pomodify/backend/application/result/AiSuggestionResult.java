package com.pomodify.backend.application.result;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class AiSuggestionResult {
    private String suggestedNote;
    private String motivationLevel;
    private boolean isFallback;
    private String suggestedTip;

    public AiSuggestionResult(String suggestedNote, String motivationLevel, boolean isFallback) {
        this(suggestedNote, motivationLevel, isFallback, null);
    }
}
