package com.pomodify.backend.application.service;

import com.pomodify.backend.application.command.session.*;
import com.pomodify.backend.application.dto.SessionTodoItemDto;
import com.pomodify.backend.application.helper.DomainHelper;
import com.pomodify.backend.application.helper.UserHelper;
import com.pomodify.backend.application.result.SessionResult;
import com.pomodify.backend.domain.enums.CyclePhase;
import com.pomodify.backend.domain.enums.SessionStatus;
import com.pomodify.backend.domain.enums.SessionType;
import com.pomodify.backend.domain.model.Activity;
import com.pomodify.backend.domain.model.PomodoroSession;
import com.pomodify.backend.domain.repository.PomodoroSessionRepository;
import com.pomodify.backend.domain.model.SessionNote;
import com.pomodify.backend.domain.model.SessionTodoItem;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Caching;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.util.List;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
@Slf4j
public class SessionService {

    private final PomodoroSessionRepository sessionRepository;
    private final DomainHelper domainHelper;
    private final UserHelper userHelper;
    private final PushNotificationService pushNotificationService;
    private final com.pomodify.backend.application.service.BadgeService badgeService;

    /* -------------------- CREATE -------------------- */
    @Transactional
    @CacheEvict(value = "activities", allEntries = true)
    public SessionResult create(CreateSessionCommand command) {
        userHelper.getUserOrThrow(command.user()); // ensure user exists
        Activity activity = domainHelper.getActivityOrThrow(command.activityId(), command.user());

        SessionType type = SessionType.valueOf(command.sessionType().toUpperCase());
        Duration focus = Duration.ofMinutes(command.focusTimeInMinutes());
        Duration brk = Duration.ofMinutes(command.breakTimeInMinutes());
        Integer cycles = command.cycles() != null ? command.cycles() : 1;
        long totalMinutes = (focus.toMinutes() + brk.toMinutes()) * cycles;
        Duration longBreak = null;
        Duration interval = null;
        Integer intervalCycles = null;
        
        // For Freestyle sessions, always allow long break configuration if enabled
        // (Freestyle sessions don't have a fixed total duration, so skip the 180-minute check)
        boolean isFreestyle = type == SessionType.FREESTYLE;
        boolean longBreakEnabled = command.enableLongBreak() != null && command.enableLongBreak();
        
        if (longBreakEnabled && (isFreestyle || totalMinutes > 180)) {
            // Use cycle-based interval if provided, otherwise fall back to time-based
            if (command.longBreakIntervalInCycles() != null) {
                intervalCycles = command.longBreakIntervalInCycles();
            } else if (command.longBreakIntervalInMinutes() != null) {
                if (!(command.longBreakIntervalInMinutes() == 180
                    || command.longBreakIntervalInMinutes() == 210
                    || command.longBreakIntervalInMinutes() == 240)) {
                    throw new IllegalArgumentException("Long break interval must be 180, 210, or 240 minutes");
                }
                interval = Duration.ofMinutes(command.longBreakIntervalInMinutes());
            }
            if (command.longBreakTimeInMinutes() != null) {
                longBreak = Duration.ofMinutes(command.longBreakTimeInMinutes());
            }
        }
        
        // For Freestyle sessions, set default longBreakIntervalCycles if not provided
        if (isFreestyle && intervalCycles == null) {
            intervalCycles = command.longBreakIntervalInCycles() != null ? command.longBreakIntervalInCycles() : 4;
        }

        PomodoroSession session = activity.createSession(type, focus, brk, cycles, longBreak, interval, command.note());
        
        // Set cycle-based interval if provided
        if (intervalCycles != null) {
            session.setLongBreakIntervalCycles(intervalCycles);
        }
        
        PomodoroSession saved = sessionRepository.save(session);
        log.info("Created session {} for activity {}", saved.getId(), activity.getId());
        return toResult(saved);
    }

    /* -------------------- GET -------------------- */
    @Transactional
    public SessionResult get(GetSessionCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        session.evaluateAbandonedIfExpired();
        sessionRepository.save(session);
        return toResult(session);
    }

    @Transactional
    public List<SessionResult> getAll(GetSessionsCommand command) {
        List<PomodoroSession> sessions;
        Boolean fetchDeleted = command.deleted();

        if (command.activityId() != null) {
            // Use the repository method that fetches by activity and user to avoid lazy loading issues
            sessions = sessionRepository.findByActivityIdAndUserId(command.activityId(), command.user());
        } else {
            if (Boolean.TRUE.equals(fetchDeleted)) {
                sessions = sessionRepository.findByUserId(command.user());
            } else {
                sessions = sessionRepository.findActiveByUserId(command.user());
            }
        }

        if (fetchDeleted != null) {
            sessions = sessions.stream()
                    .filter(s -> s.isDeleted() == fetchDeleted)
                    .collect(Collectors.toList());
        }

        sessions.forEach(PomodoroSession::evaluateAbandonedIfExpired);
        sessions = sessions.stream().map(sessionRepository::save).toList();

        if (command.status() != null) {
            sessions = sessions.stream()
                    .filter(s -> s.getStatus() != null && s.getStatus().name().equalsIgnoreCase(command.status()))
                    .collect(Collectors.toList());
        }

        return sessions.stream().map(this::toResult).toList();
    }

    /* -------------------- LIFECYCLE -------------------- */
    @Transactional
    public SessionResult start(StartSessionCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        Activity activity = domainHelper.getActivityOrThrow(session.getActivity().getId(), command.user());
        activity.startSession(command.sessionId());
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    @Transactional
    public SessionResult pause(PauseSessionCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        Activity activity = domainHelper.getActivityOrThrow(session.getActivity().getId(), command.user());
        activity.pauseSession(command.sessionId(), command.note());
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    @Transactional
    public SessionResult resume(ResumeSessionCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        Activity activity = domainHelper.getActivityOrThrow(session.getActivity().getId(), command.user());
        activity.resumeSession(command.sessionId());
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    @Transactional
    @CacheEvict(value = "activities", allEntries = true)
    public SessionResult stop(StopSessionCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        Activity activity = domainHelper.getActivityOrThrow(session.getActivity().getId(), command.user());
        session.stopSession();
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    @Transactional
    @CacheEvict(value = "activities", allEntries = true)
    public SessionResult completeEarly(CompleteEarlyCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        Activity activity = domainHelper.getActivityOrThrow(session.getActivity().getId(), command.user());
        activity.completeEarly(command.sessionId());
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    @Transactional
    @CacheEvict(value = "activities", allEntries = true)
    public SessionResult completePhase(CompletePhaseCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        Activity activity = domainHelper.getActivityOrThrow(session.getActivity().getId(), command.user());
        activity.completePhase(command.sessionId(), command.note());
        PomodoroSession saved = sessionRepository.save(session);
        
        // If session just became COMPLETED (classic), send completion push only (no duplicate phase notification)
        if (saved.getStatus() == SessionStatus.COMPLETED) {
            int completed = saved.getCyclesCompleted() != null ? saved.getCyclesCompleted() : 0;
            try {
                pushNotificationService.sendNotificationToUser(command.user(), "🎉 Session Complete!", "You finished " + completed + " focus cycle(s). Great work!");
            } catch (IllegalStateException e) {
                // Notifications disabled - ignore
            }
            // Award badges if eligible (BadgeService computes current streak internally)
            badgeService.awardBadgesIfEligible(command.user());
        } else {
            // Notify user on phase change with heads-up style messages
            String title;
            String body;

            if (saved.getCurrentPhase() == CyclePhase.BREAK) {
                // Just entered BREAK phase (focus completed)
                int focusMinutes = (int) saved.getFocusDuration().toMinutes();
                title = "☕ It's Break Time!";
                body = String.format("%d minutes of focus completed", focusMinutes);
            } else if (saved.getCurrentPhase() == CyclePhase.LONG_BREAK) {
                // Just entered LONG_BREAK phase (focus completed)
                int focusMinutes = (int) saved.getFocusDuration().toMinutes();
                title = "🌟 Long Break Time!";
                body = String.format("%d minutes of focus completed. Take a longer rest!", focusMinutes);
            } else {
                // Just entered FOCUS phase (break completed)
                title = "🔥 Focus Now!";
                body = "Break is done. Time to get back to work!";
            }

            try {
                pushNotificationService.sendNotificationToUser(command.user(), title, body);
            } catch (IllegalStateException e) {
                // Notifications disabled - ignore
            }
        }
        return toResult(saved);
    }

    @Transactional
    public SessionResult skipPhase(SkipPhaseCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        Activity activity = domainHelper.getActivityOrThrow(session.getActivity().getId(), command.user());
        session.skipPhase();
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    @Transactional
    public SessionResult resetSession(ResetSessionCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        session.resetSession();
        PomodoroSession saved = sessionRepository.save(session);
        log.info("Reset session {} to NOT_STARTED", saved.getId());
        return toResult(saved);
    }

        @Transactional
        @CacheEvict(value = "activities", allEntries = true)
        public SessionResult updateSession(UpdateSessionCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        Activity activity = domainHelper.getActivityOrThrow(session.getActivity().getId(), command.user());

        // Enforce edit restriction: only allow updates when status is NOT_STARTED
        if (session.getStatus() != SessionStatus.NOT_STARTED) {
            throw new IllegalStateException("Cannot edit session while in progress, paused, completed, or abandoned");
        }

        SessionType newType = command.sessionType() != null
            ? SessionType.valueOf(command.sessionType().toUpperCase())
            : null;
        Duration newFocus = command.focusTimeInMinutes() != null
            ? Duration.ofMinutes(command.focusTimeInMinutes())
            : null;
        Duration newBreak = command.breakTimeInMinutes() != null
            ? Duration.ofMinutes(command.breakTimeInMinutes())
            : null;
        Integer newCycles = command.cycles();
        Duration newLongBreak = session.getLongBreakDuration();
        Duration newInterval = session.getLongBreakInterval();
        Integer newIntervalCycles = command.longBreakIntervalInCycles() != null
                ? command.longBreakIntervalInCycles()
                : session.getLongBreakIntervalCycles();
        boolean longBreakExplicitlyChanged = command.enableLongBreak() != null
                || command.longBreakTimeInMinutes() != null
                || command.longBreakIntervalInMinutes() != null
                || command.longBreakIntervalInCycles() != null;

        if (command.enableLongBreak() != null) {
            if (Boolean.TRUE.equals(command.enableLongBreak())) {
                if (command.longBreakTimeInMinutes() != null) {
                    newLongBreak = Duration.ofMinutes(command.longBreakTimeInMinutes());
                }
                if (command.longBreakIntervalInMinutes() != null) {
                    newInterval = Duration.ofMinutes(command.longBreakIntervalInMinutes());
                }
            } else {
                newLongBreak = null;
                newInterval = null;
                newIntervalCycles = null;
            }
        } else {
            if (command.longBreakTimeInMinutes() != null) {
                newLongBreak = Duration.ofMinutes(command.longBreakTimeInMinutes());
            }
            if (command.longBreakIntervalInMinutes() != null) {
                newInterval = Duration.ofMinutes(command.longBreakIntervalInMinutes());
            }
        }

        SessionType effectiveType = newType != null ? newType : session.getSessionType();
        Duration effectiveFocus = newFocus != null ? newFocus : session.getFocusDuration();
        Duration effectiveBreak = newBreak != null ? newBreak : session.getBreakDuration();
        int effectiveCycles = newCycles != null ? newCycles : (session.getTotalCycles() != null ? session.getTotalCycles() : 1);
        long totalMinutes = (effectiveFocus.toMinutes() + effectiveBreak.toMinutes()) * effectiveCycles;

        if (effectiveType != SessionType.FREESTYLE && totalMinutes <= 180) {
            newLongBreak = null;
            newInterval = null;
            newIntervalCycles = null;
        } else if (Boolean.TRUE.equals(command.enableLongBreak()) && effectiveType != SessionType.FREESTYLE) {
            // Only validate time-based interval if cycle-based is not provided
            if (newIntervalCycles == null) {
                Long intervalMinutes = newInterval != null ? newInterval.toMinutes() : null;
                if (intervalMinutes == null
                    || !(intervalMinutes == 180L || intervalMinutes == 210L || intervalMinutes == 240L)) {
                    throw new IllegalArgumentException("Long break interval must be 180, 210, or 240 minutes");
                }
            }
        }

        if (newBreak != null || longBreakExplicitlyChanged) {
            session.validateBreaks(
                    newBreak != null ? newBreak : session.getBreakDuration(),
                    newLongBreak,
                    newInterval,
                    newIntervalCycles
            );
        }

        session.updateSettings(newType, newFocus, newBreak, newCycles);
        session.setLongBreakDuration(newLongBreak);
        session.setLongBreakInterval(newInterval);
        session.setLongBreakIntervalCycles(newIntervalCycles);
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
        }

    @Transactional
    public SessionResult updateNote(UpdateSessionNoteCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        com.pomodify.backend.application.mapper.SessionNoteMapper.applyDtoToSession(session, command.note());
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    @Transactional
    public SessionResult toggleTodoItem(Long userId, Long sessionId, Long itemId) {
        PomodoroSession session = domainHelper.getSessionOrThrow(sessionId, userId);
        SessionNote note = session.getNote();
        if (note == null || note.getItems() == null) {
            throw new IllegalArgumentException("No checklist items found for this session");
        }
        SessionTodoItem item = note.getItems().stream()
                .filter(i -> itemId.equals(i.getId()))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Checklist item not found"));
        item.setDone(!item.isDone());
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    @Transactional
    public SessionResult patchTodoItem(Long userId, Long sessionId, Long itemId, SessionTodoItemDto patch) {
        PomodoroSession session = domainHelper.getSessionOrThrow(sessionId, userId);
        SessionNote note = session.getNote();
        if (note == null || note.getItems() == null) {
            throw new IllegalArgumentException("No checklist items found for this session");
        }
        SessionTodoItem item = note.getItems().stream()
                .filter(i -> itemId.equals(i.getId()))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Checklist item not found"));

        if (patch.text() != null) {
            item.setText(patch.text());
        }
        // we allow explicitly setting done; if you want only toggle, use toggleTodoItem
        item.setDone(patch.done());
        if (patch.orderIndex() != null) {
            item.setOrderIndex(patch.orderIndex());
        }

        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    @Transactional
    public SessionResult deleteTodoItem(Long userId, Long sessionId, Long itemId) {
        PomodoroSession session = domainHelper.getSessionOrThrow(sessionId, userId);
        SessionNote note = session.getNote();
        if (note == null || note.getItems() == null) {
            throw new IllegalArgumentException("No checklist items found for this session");
        }
        boolean removed = note.getItems().removeIf(i -> itemId.equals(i.getId()));
        if (!removed) {
            throw new IllegalArgumentException("Checklist item not found");
        }
        PomodoroSession saved = sessionRepository.save(session);
        return toResult(saved);
    }

    /* -------------------- DELETE -------------------- */
    @Transactional
    public void delete(DeleteSessionCommand command) {
        PomodoroSession session = domainHelper.getSessionOrThrow(command.sessionId(), command.user());
        session.delete();
        sessionRepository.save(session);
        log.info("Soft deleted session {} by setting isDeleted=true", command.sessionId());
    }

    @Transactional
    @CacheEvict(value = "activities", allEntries = true)
    public void clearAllSessions(Long userId) {
        userHelper.getUserOrThrow(userId);
        sessionRepository.deleteAllByUserId(userId);
        log.info("Cleared all sessions for user {}", userId);
    }

    /* -------------------- MAPPER -------------------- */
    private SessionResult toResult(PomodoroSession s) {
        int cycles;
        int totalMinutes;

        if (SessionType.FREESTYLE.equals(s.getSessionType())) {
            int completed = s.getCyclesCompleted() != null ? s.getCyclesCompleted() : 0;
            cycles = completed; // FREESTYLE: cycles represent completed rounds
            totalMinutes = completed * (int)(s.getFocusDuration().toMinutes() + s.getBreakDuration().toMinutes());
            // Note: by spec, partial focus time is not added on finish; only add an extra cycle if finishing during BREAK (handled above)
        } else {
            cycles = s.getTotalCycles() != null ? s.getTotalCycles() : 1;
            totalMinutes = (int) (s.getFocusDuration().toMinutes() + s.getBreakDuration().toMinutes()) * cycles;
        }
        long totalElapsedSeconds = s.calculateTotalElapsed().getSeconds();

        // Use the enhanced timer calculation from domain model
        long remainingPhaseSeconds = s.getRemainingPhaseSeconds();
        
        // Map long break settings
        Integer longBreakTimeInMinutes = s.getLongBreakDuration() != null 
                ? (int) s.getLongBreakDuration().toMinutes() 
                : null;
        Integer longBreakIntervalCycles = s.getLongBreakIntervalCycles();

        return SessionResult.builder()
                .id(s.getId())
                .activityId(s.getActivity() != null ? s.getActivity().getId() : null)
                .sessionType(s.getSessionType() != null ? s.getSessionType().name() : null)
                .status(s.getStatus() != null ? s.getStatus().name() : SessionStatus.NOT_STARTED.name())
                .currentPhase(s.getCurrentPhase() != null ? s.getCurrentPhase().name() : null)
                .focusTimeInMinutes((int) s.getFocusDuration().toMinutes())
                .breakTimeInMinutes((int) s.getBreakDuration().toMinutes())
                .cycles(cycles)
                .cyclesCompleted(s.getCyclesCompleted() != null ? s.getCyclesCompleted() : 0)
                .totalTimeInMinutes(totalMinutes)
                .totalElapsedSeconds(totalElapsedSeconds)
                .remainingPhaseSeconds(remainingPhaseSeconds)
                .longBreakTimeInMinutes(longBreakTimeInMinutes)
                .longBreakIntervalCycles(longBreakIntervalCycles)
                .note(com.pomodify.backend.application.mapper.SessionNoteMapper.toDto(s.getNote()))
                .startedAt(s.getStartedAt())
                .completedAt(s.getCompletedAt())
                .createdAt(s.getCreatedAt())
                .phaseNotified(s.getPhaseNotified())
                .build();
    }
}
