package com.pomodify.backend.application.exception;

import com.pomodify.backend.presentation.controller.ReportsController;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.LockedException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.security.access.AccessDeniedException;

import java.util.List;
import java.util.Map;

@RestControllerAdvice
@Slf4j
public class GlobalExceptionHandler {

    private Map<String, String> messageBody(String message, String fallback) {
        return Map.of("message", (message != null && !message.isBlank()) ? message : fallback);
    }

    @ExceptionHandler(JwtExpiredException.class)
    public ResponseEntity<Map<String, Object>> handleExpiredJwt(AuthenticationException e) {
        String msg = (e.getMessage() != null && !e.getMessage().isBlank()) ? e.getMessage() : "Token expired";
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(Map.of(
                        "message", msg,
                        "code", "TOKEN_EXPIRED"
                ));
    }

    @ExceptionHandler(AuthenticationCredentialsNotFoundException.class)
    public ResponseEntity<Map<String, String>> handleAuthCredentialsMissing(AuthenticationCredentialsNotFoundException e) {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(messageBody(e.getMessage(), "Authentication credentials not found"));
    }

    @ExceptionHandler(BadCredentialsException.class)
    public ResponseEntity<Map<String, String>> handleBadCredentials(BadCredentialsException e) {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(messageBody(e.getMessage(), "Invalid credentials"));
    }

    @ExceptionHandler(LockedException.class)
    public ResponseEntity<Map<String, String>> handleLockedException(LockedException e) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(messageBody(e.getMessage(), "Account is locked"));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> handleIllegalArgument(IllegalArgumentException e) {
        return ResponseEntity
                .badRequest()
                .body(messageBody(e.getMessage(), "Invalid request"));
    }

    @ExceptionHandler(ReportsController.InvalidSummaryRequestException.class)
    public ResponseEntity<Map<String, Object>> handleInvalidSummaryRequest(ReportsController.InvalidSummaryRequestException e) {
        String msg = (e.getMessage() != null && !e.getMessage().isBlank()) ? e.getMessage() : "Invalid summary request";
        List<ReportsController.FieldError> errors = e.getErrors() != null ? e.getErrors() : List.of();
        return ResponseEntity.badRequest()
                .body(Map.of(
                        "message", msg,
                        "errors", errors
                ));
    }

    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<Map<String, String>> handleIllegalState(IllegalStateException e) {
        // Use CONFLICT (409) for business logic state errors, not UNAUTHORIZED (401)
        // 401 triggers auth refresh/logout in the frontend interceptor
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(messageBody(e.getMessage(), "Invalid operation state"));
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<Map<String, String>> handleAccessDenied(AccessDeniedException e) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(messageBody(e.getMessage(), "Access denied"));
    }

    @ExceptionHandler(org.springframework.web.bind.MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, String>> handleValidation(org.springframework.web.bind.MethodArgumentNotValidException e) {
        log.warn("Validation error: {}", e.getMessage());
        String errorMessage = e.getBindingResult().getFieldErrors()
                .stream()
                .map(err -> err.getField() + ": " + err.getDefaultMessage())
                .findFirst()
                .orElse("Invalid request");
        return ResponseEntity.badRequest().body(messageBody(errorMessage, "Invalid request"));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, String>> handleHttpMessageNotReadable(HttpMessageNotReadableException e) {
        log.error("Failed to parse request body: {} - {}", e.getClass().getSimpleName(), e.getMessage(), e);
        return ResponseEntity.badRequest().body(Map.of("message", "Invalid request body"));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, String>> handleAll(Exception e) {
        log.error("=== UNHANDLED EXCEPTION ===");
        log.error("Exception type: {}", e.getClass().getName());
        log.error("Exception message: {}", e.getMessage());
        log.error("Full stack trace:", e);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("message", "An unexpected internal error occurred"));
    }
}
