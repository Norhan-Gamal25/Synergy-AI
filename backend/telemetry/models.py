"""
Telemetry models for Synergy AI.

Architecture
------------
SessionLog  — one row per exam / learning session.
              Anchors all events to a user + session window.

EventLog    — one row per individual client-side event.
              High-volume; kept lean on purpose:
                • event_type  — short discriminator string (indexed)
                • timestamp   — microsecond-precision client-side time
                • payload     — arbitrary structured data (JSON)
              Foreign-keyed to SessionLog with CASCADE delete so
              purging a session clears its event history atomically.

Performance notes
-----------------
• `db_index=True` on event_type and timestamp supports the two most
  common query patterns: "all events of type X" and "events in time range".
• JSONField is used for payload — avoids a schema migration every time
  a new client-side metric is added.
• No auto_now_add on EventLog.timestamp: the *client* supplies the
  timestamp so event order is preserved even when writes arrive late or
  out of order (e.g., mobile offline sync).
"""

import uuid

from django.conf import settings
from django.db import models


class SessionLog(models.Model):
    """
    Represents one distinct session (exam attempt, practice session, etc.)
    for a single user.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="sessions",
        db_index=True,
    )

    # The assignment being worked on (nullable — sessions may be free-form)
    assignment = models.ForeignKey(
        "assignments.Assignment",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sessions",
        db_index=True,
        help_text="Assignment this session belongs to, when known.",
    )

    # Logical identifier supplied by the client (e.g., "exam-42", "course-7-unit-3")
    session_ref = models.CharField(max_length=255, db_index=True)

    started_at = models.DateTimeField(auto_now_add=True)
    ended_at = models.DateTimeField(null=True, blank=True)

    # Arbitrary session-level metadata (browser UA, screen res, etc.)
    meta = models.JSONField(default=dict, blank=True)

    class Meta:
        verbose_name = "Session Log"
        verbose_name_plural = "Session Logs"
        ordering = ["-started_at"]
        indexes = [
            models.Index(fields=["user", "started_at"]),
        ]

    def __str__(self) -> str:
        return f"Session {self.id} | user={self.user_id} | ref={self.session_ref}"


class EventType(models.TextChoices):
    KEYSTROKE = "keystroke", "Keystroke"
    PASTE_ATTEMPT = "paste_attempt", "Paste Attempt"
    # Sub-threshold paste (< 40 chars: variable names, tokens, short lines).
    # Logged for transparency but NEVER escalates risk on its own — coding
    # legitimately involves small copies, and punishing them teaches students
    # that programming itself is suspicious.
    PASTE_SMALL = "paste_small", "Small Paste (benign)"
    COPY_ATTEMPT = "copy_attempt", "Copy Attempt"
    IDLE = "idle", "Idle"
    FOCUS_LOST = "focus_lost", "Focus Lost"
    FOCUS_GAINED = "focus_gained", "Focus Gained"
    TAB_SWITCH = "tab_switch", "Tab Switch"
    MOUSE_LEAVE = "mouse_leave", "Mouse Leave"
    # Catch-all for future client-side event types
    CUSTOM = "custom", "Custom"


class EventLog(models.Model):
    """
    A single telemetry event inside a session.

    Kept intentionally narrow — all variable data lives in `payload` so
    the schema never blocks client-side iteration on event shapes.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    session = models.ForeignKey(
        SessionLog,
        on_delete=models.CASCADE,
        related_name="events",
        db_index=True,
    )

    event_type = models.CharField(
        max_length=30,
        choices=EventType.choices,
        db_index=True,
    )

    # Client-supplied UTC timestamp — preserved as-is for ordering fidelity.
    timestamp = models.DateTimeField(db_index=True)

    # Flexible per-event data: key pressed, duration, element id, etc.
    payload = models.JSONField(default=dict, blank=True)

    # Server-side ingestion time — useful for lag analysis.
    ingested_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Event Log"
        verbose_name_plural = "Event Logs"
        # Default sort: chronological within a session.
        ordering = ["session_id", "timestamp"]
        indexes = [
            # Composite: all events for a session in time order (most common query)
            models.Index(fields=["session", "timestamp"]),
            # Filter by event type across sessions (anomaly detection queries)
            models.Index(fields=["event_type", "timestamp"]),
        ]

    def __str__(self) -> str:
        return f"[{self.event_type}] @ {self.timestamp} in session {self.session_id}"


class RiskLevel(models.TextChoices):
    """Mirror of the Sentinel's risk_level vocabulary."""

    NONE = "NONE", "None"
    LOW = "LOW", "Low"
    MEDIUM = "MEDIUM", "Medium"
    HIGH = "HIGH", "High"
    CRITICAL = "CRITICAL", "Critical"


class SentinelAction(models.TextChoices):
    """Mirror of the Sentinel's recommended_action vocabulary."""

    ALLOW = "ALLOW", "Allow"
    WARN_STUDENT = "WARN_STUDENT", "Warn Student"
    NOTIFY_TEACHER = "NOTIFY_TEACHER", "Notify Teacher"
    LOCK_SESSION = "LOCK_SESSION", "Lock Session"


class IntegrityFlag(models.Model):
    """
    A persisted Sentinel verdict at MEDIUM risk or above.

    Written automatically by the agent pipeline whenever the Sentinel
    detects an integrity violation, so professors get a durable,
    queryable "cheating feed" in Django admin — across every subject
    (CS and Math sessions feed the same table).

    The full raw verdict is kept in `verdict` JSON for audit purposes;
    the scalar columns exist for cheap admin filtering and ordering.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    session = models.ForeignKey(
        SessionLog,
        on_delete=models.CASCADE,
        related_name="integrity_flags",
        db_index=True,
    )

    # Denormalised from session for cheap cross-session admin filtering
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="integrity_flags",
        db_index=True,
    )

    risk_level = models.CharField(
        max_length=10,
        choices=RiskLevel.choices,
        db_index=True,
    )
    recommended_action = models.CharField(
        max_length=20,
        choices=SentinelAction.choices,
        default=SentinelAction.WARN_STUDENT,
        db_index=True,
    )

    # Triggered rule IDs (e.g. ["RULE-01", "RULE-02"]) + evidence map
    rules_triggered = models.JSONField(default=list, blank=True)
    evidence = models.JSONField(default=dict, blank=True)

    # Gateway route label (e.g. "ROUTE:BOTH") — context for the professor
    route = models.CharField(max_length=30, blank=True, default="")
    struggle_level = models.PositiveSmallIntegerField(default=0)

    # Truncated student query that triggered the flag (professor review aid)
    query_excerpt = models.TextField(blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        verbose_name = "Integrity Flag"
        verbose_name_plural = "Integrity Flags"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["risk_level", "created_at"]),
            models.Index(fields=["user", "created_at"]),
        ]

    def __str__(self) -> str:
        return (
            f"{self.risk_level} | {self.user_id} @ "
            f"{self.created_at:%Y-%m-%d %H:%M} | {', '.join(self.rules_triggered)}"
        )


class CognitiveStat(models.Model):
    """
    Per-student, per-assignment learning analytics — the data behind the
    professor's "True Capability Score".

    The score separates genuine effort (questions asked, struggle that
    resolves) from integrity violations (paste bursts, flagged sessions):

        TCS = 100
              - 12 × integrity_flags      (hard penalty: caught cheating)
              - 2  × paste_attempts       (blocked pastes still signal intent)
              - 0.5 × (focus_lost + tab_switches)
              - 3  × max_struggle_level   (unresolved struggle lowers score)
              + 0.5 × asks                (capped +10: engagement bonus)

    clamped to [0, 100]. A student who struggled (high max_struggle) but
    never tripped the Sentinel scores far higher than a clean-looking
    session with paste flags — effort is validated, not just compliance.
    """

    id = models.BigAutoField(primary_key=True)

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="cognitive_stats",
        db_index=True,
    )
    assignment = models.ForeignKey(
        "assignments.Assignment",
        on_delete=models.CASCADE,
        related_name="cognitive_stats",
        db_index=True,
    )

    sessions_count = models.PositiveIntegerField(default=0)
    keystrokes = models.PositiveIntegerField(default=0)
    paste_attempts = models.PositiveIntegerField(default=0)
    copy_attempts = models.PositiveIntegerField(default=0)
    focus_lost = models.PositiveIntegerField(default=0)
    tab_switches = models.PositiveIntegerField(default=0)
    asks = models.PositiveIntegerField(default=0)
    integrity_flags = models.PositiveIntegerField(default=0)
    max_struggle_level = models.PositiveSmallIntegerField(default=0)

    true_capability_score = models.FloatField(default=100.0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Cognitive Stat"
        verbose_name_plural = "Cognitive Stats"
        ordering = ["assignment", "-true_capability_score"]
        unique_together = [("user", "assignment")]
        indexes = [
            models.Index(fields=["assignment", "-true_capability_score"]),
        ]

    # Weights — tweak here; recompute() picks them up.
    W_FLAG = 12.0
    W_PASTE = 2.0
    W_DISTRACTION = 0.5
    W_STRUGGLE = 3.0
    BONUS_ASK = 0.5
    ASK_BONUS_CAP = 20

    def recompute(self) -> float:
        engagement_bonus = self.BONUS_ASK * min(self.asks, self.ASK_BONUS_CAP)
        score = (
            100.0
            - self.W_FLAG * self.integrity_flags
            - self.W_PASTE * self.paste_attempts
            - self.W_DISTRACTION * (self.focus_lost + self.tab_switches)
            - self.W_STRUGGLE * self.max_struggle_level
            + engagement_bonus
        )
        self.true_capability_score = round(max(0.0, min(100.0, score)), 1)
        return self.true_capability_score

    def __str__(self) -> str:
        return (
            f"{self.user_id}@{self.assignment_id}: "
            f"TCS={self.true_capability_score}"
        )
