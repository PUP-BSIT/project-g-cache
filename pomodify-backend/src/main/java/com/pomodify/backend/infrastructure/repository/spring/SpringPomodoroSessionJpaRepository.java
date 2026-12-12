package com.pomodify.backend.infrastructure.repository.spring;

import com.pomodify.backend.domain.model.PomodoroSession;
import com.pomodify.backend.domain.enums.SessionStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.domain.Pageable;

import java.util.List;
import java.util.Optional;

public interface SpringPomodoroSessionJpaRepository extends JpaRepository<PomodoroSession, Long> {

    @Query("select s from PomodoroSession s where s.id=:id and s.activity.user.id=:userId")
    Optional<PomodoroSession> findByIdAndUserId(@Param("id") Long id, @Param("userId") Long userId);

    @Query("select s from PomodoroSession s where s.activity.user.id=:userId")
    List<PomodoroSession> findByUserId(@Param("userId") Long userId);

    @Query("select s from PomodoroSession s where s.activity.user.id=:userId and s.isDeleted=false")
    List<PomodoroSession> findActiveByUserId(@Param("userId") Long userId);

    @Query("select s from PomodoroSession s where s.activity.id=:activityId")
    List<PomodoroSession> findByActivityId(@Param("activityId") Long activityId);

    @Query("select s from PomodoroSession s where s.activity.id=:activityId and s.activity.user.id=:userId")
    List<PomodoroSession> findByActivityIdAndUserId(@Param("activityId") Long activityId, @Param("userId") Long userId);

    @Query("select case when count(s)>0 then true else false end from PomodoroSession s where s.id=:id and s.activity.user.id=:userId")
    boolean existsByIdAndUserId(@Param("id") Long id, @Param("userId") Long userId);

    @Query("select s from PomodoroSession s JOIN FETCH s.activity where s.activity.user.id=:userId and s.status = :status and s.isDeleted = false and s.activity.isDeleted = false and s.completedAt between :start and :end")
    List<PomodoroSession> findCompletedByUserIdBetween(@Param("userId") Long userId, @Param("status") SessionStatus status, @Param("start") java.time.LocalDateTime start, @Param("end") java.time.LocalDateTime end);

    @Query("select s from PomodoroSession s JOIN FETCH s.activity where s.activity.user.id=:userId and s.status = :status and s.isDeleted = false and s.activity.isDeleted = false")
    List<PomodoroSession> findCompletedByUserId(@Param("userId") Long userId, @Param("status") SessionStatus status);

    @Query("select s from PomodoroSession s JOIN FETCH s.activity where s.activity.user.id=:userId and s.status = :status and s.isDeleted = false and s.activity.isDeleted = false order by s.completedAt desc")
    List<PomodoroSession> findRecentCompletedByUserId(@Param("userId") Long userId, @Param("status") SessionStatus status, Pageable pageable);

    @Query("SELECT n.content FROM PomodoroSession s JOIN s.note n WHERE s.activity.id = :activityId AND s.isDeleted = false AND n.content IS NOT NULL ORDER BY s.completedAt DESC")
    List<String> findRecentNotesByActivityId(@Param("activityId") Long activityId, Pageable pageable);

    @Query("SELECT s FROM PomodoroSession s JOIN FETCH s.activity a JOIN FETCH a.user " +
           "WHERE s.status = 'IN_PROGRESS' " +
           "AND s.isDeleted = false " +
           "AND s.phaseEndTime IS NOT NULL " +
           "AND s.phaseEndTime <= :now " +
           "AND (s.phaseNotified = false OR s.phaseNotified IS NULL)")
    List<PomodoroSession> findSessionsNeedingNotification(@Param("now") java.time.LocalDateTime now);

    // Delete session todo items for all sessions belonging to a user
    @org.springframework.data.jpa.repository.Modifying
    @Query(value = "DELETE FROM session_todo_item WHERE note_id IN " +
           "(SELECT sn.id FROM session_note sn " +
           "JOIN pomodoro_session ps ON sn.pomodoro_session_id = ps.id " +
           "JOIN activity a ON ps.activity_id = a.id " +
           "WHERE a.user_id = :userId)", nativeQuery = true)
    void deleteAllTodoItemsByUserId(@Param("userId") Long userId);

    // Delete session notes for all sessions belonging to a user
    @org.springframework.data.jpa.repository.Modifying
    @Query(value = "DELETE FROM session_note WHERE pomodoro_session_id IN " +
           "(SELECT ps.id FROM pomodoro_session ps " +
           "JOIN activity a ON ps.activity_id = a.id " +
           "WHERE a.user_id = :userId)", nativeQuery = true)
    void deleteAllNotesByUserId(@Param("userId") Long userId);

    // Delete all sessions belonging to a user
    @org.springframework.data.jpa.repository.Modifying
    @Query(value = "DELETE FROM pomodoro_session WHERE activity_id IN " +
           "(SELECT id FROM activity WHERE user_id = :userId)", nativeQuery = true)
    void deleteAllByUserId(@Param("userId") Long userId);
}
