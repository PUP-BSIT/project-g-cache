package com.pomodify.backend.presentation.dto.response;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@NoArgsConstructor
@AllArgsConstructor
public class AiSuggestionResponse {
    private String suggestedNote;
    private String motivationLevel;
    private boolean isFallback;
    private String suggestedTip;

    public AiSuggestionResponse(String suggestedNote, String motivationLevel, boolean isFallback) {
        this(suggestedNote, motivationLevel, isFallback, null);
    }
}
