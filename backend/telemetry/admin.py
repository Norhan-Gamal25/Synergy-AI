"""
Admin configuration for Telemetry models.

SessionLog    — list view with user/ref/assignment/started_at; inline EventLog preview.
EventLog      — standalone changelist with filtering by event_type.
IntegrityFlag — the professor's anti-cheat dashboard: a combined feed of
                every Sentinel verdict (CS and Math alike) at MEDIUM risk
                or above, filterable by severity, rule, and subject.
"""

from django.contrib import admin
from django.utils.html import format_html

from .models import CognitiveStat, EventLog, IntegrityFlag, SessionLog


class EventLogInline(admin.TabularInline):
    """Show the first 20 events directly on the SessionLog detail page."""

    model = EventLog
    extra = 0
    max_num = 20
    readonly_fields = ("id", "event_type", "timestamp", "payload", "ingested_at")
    fields = ("event_type", "timestamp", "payload", "ingested_at")
    ordering = ("timestamp",)
    can_delete = False
    show_change_link = True


class IntegrityFlagInline(admin.TabularInline):
    """Sentinel verdicts recorded during this session (newest first)."""

    model = IntegrityFlag
    extra = 0
    max_num = 0
    readonly_fields = (
        "created_at", "risk_level", "recommended_action",
        "rules_triggered", "route", "struggle_level", "query_excerpt",
        "evidence",
    )
    fields = readonly_fields
    ordering = ("-created_at",)
    can_delete = False
    show_change_link = True

    def has_add_permission(self, request, obj=None) -> bool:
        return False  # flags are written exclusively by the agent pipeline


@admin.register(SessionLog)
class SessionLogAdmin(admin.ModelAdmin):
    list_display = (
        "id", "user", "assignment_link", "session_ref", "started_at", "ended_at",
    )
    list_filter = ("started_at", "assignment__subject_type")
    search_fields = ("user__email", "session_ref", "assignment__title")
    readonly_fields = ("id", "started_at")
    ordering = ("-started_at",)
    inlines = [EventLogInline, IntegrityFlagInline]

    @admin.display(description="Assignment")
    def assignment_link(self, obj: SessionLog) -> str:
        if obj.assignment is None:
            return "—"
        return format_html(
            "<strong>{}</strong> <span style='color:#6b7280'>[{}]</span>",
            obj.assignment.title,
            obj.assignment.subject_type,
        )


@admin.register(EventLog)
class EventLogAdmin(admin.ModelAdmin):
    list_display = ("id", "session", "event_type", "timestamp", "ingested_at")
    list_filter = ("event_type", "ingested_at")
    search_fields = ("session__session_ref", "session__user__email")
    readonly_fields = ("id", "ingested_at")
    ordering = ("-timestamp",)


@admin.register(CognitiveStat)
class CognitiveStatAdmin(admin.ModelAdmin):
    """
    The professor's cognitive dashboard — the True Capability Score table.

    One row per (student, assignment): effort signals on one side, integrity
    signals on the other, and a single 0–100 score that validates genuine
    struggle-and-learn behaviour over suspiciously clean sessions.
    """

    list_display = (
        "student",
        "assignment_title",
        "colored_tcs",
        "integrity_flags",
        "paste_attempts",
        "asks",
        "max_struggle_level",
        "keystrokes",
        "sessions_count",
        "updated_at",
    )
    list_filter = (
        "assignment__subject_type",
        "assignment__language",
        "assignment",
    )
    search_fields = ("user__email", "user__full_name", "assignment__title")
    readonly_fields = (
        "id", "user", "assignment", "sessions_count", "keystrokes",
        "paste_attempts", "copy_attempts", "focus_lost", "tab_switches",
        "asks", "integrity_flags", "max_struggle_level",
        "true_capability_score", "updated_at",
    )
    ordering = ("assignment", "-true_capability_score")
    list_per_page = 100

    # Stats are pipeline-generated; admins may delete but never edit.
    def has_add_permission(self, request) -> bool:
        return False

    def has_change_permission(self, request, obj=None) -> bool:
        return False

    @admin.display(description="Student")
    def student(self, obj: CognitiveStat) -> str:
        return obj.user.get_full_name() or obj.user.email or f"user {obj.user_id}"

    @admin.display(description="Assignment")
    def assignment_title(self, obj: CognitiveStat) -> str:
        return f"{obj.assignment.title} [{obj.assignment.language or obj.assignment.subject_type}]"

    @admin.display(description="True Capability Score", ordering="true_capability_score")
    def colored_tcs(self, obj: CognitiveStat):
        score = obj.true_capability_score
        if score >= 80:
            bg, fg = "#dcfce7", "#166534"
        elif score >= 60:
            bg, fg = "#fef9c3", "#854d0e"
        else:
            bg, fg = "#fee2e2", "#991b1b"
        return format_html(
            "<span style='background:{};color:{};padding:2px 10px;"
            "border-radius:9999px;font-weight:700;font-size:12px'>{}</span>",
            bg, fg, score,
        )


@admin.register(IntegrityFlag)
class IntegrityFlagAdmin(admin.ModelAdmin):
    """
    The professor's combined integrity feed.

    One table, every subject: a paste burst in a Python challenge and a
    suspiciously perfect LaTeX step in a Calculus problem surface in the
    same chronological stream, colour-coded by severity.
    """

    list_display = (
        "colored_risk",
        "student",
        "assignment_title",
        "rules_summary",
        "recommended_action",
        "route",
        "struggle_level",
        "created_at",
    )
    list_filter = (
        "risk_level",
        "recommended_action",
        "session__assignment__subject_type",
        "created_at",
    )
    search_fields = (
        "user__email",
        "user__full_name",
        "session__assignment__title",
        "query_excerpt",
    )
    readonly_fields = (
        "id", "session", "user", "risk_level", "recommended_action",
        "rules_triggered", "evidence", "route", "struggle_level",
        "query_excerpt", "created_at",
    )
    ordering = ("-created_at",)
    date_hierarchy = "created_at"
    list_per_page = 50

    # Flags are pipeline-generated; admins may delete but never edit.
    def has_add_permission(self, request) -> bool:
        return False

    def has_change_permission(self, request, obj=None) -> bool:
        return False

    # ── Display helpers ────────────────────────────────────────────────────

    @admin.display(description="Risk", ordering="risk_level")
    def colored_risk(self, obj: IntegrityFlag):
        colors = {
            "MEDIUM": "#b45309",
            "HIGH": "#b91c1c",
            "CRITICAL": "#ffffff",
        }
        bg = {"CRITICAL": "#7f1d1d"}.get(obj.risk_level, "#f3f4f6")
        return format_html(
            "<span style='background:{};color:{};padding:2px 8px;"
            "border-radius:4px;font-weight:700;font-size:11px'>{}</span>",
            bg,
            colors.get(obj.risk_level, "#374151"),
            obj.risk_level,
        )

    @admin.display(description="Student")
    def student(self, obj: IntegrityFlag) -> str:
        return obj.user.get_full_name() or obj.user.email or f"user {obj.user_id}"

    @admin.display(description="Assignment")
    def assignment_title(self, obj: IntegrityFlag) -> str:
        assignment = getattr(obj.session, "assignment", None)
        if assignment is None:
            return "—"
        return f"{assignment.title} [{assignment.subject_type}]"

    @admin.display(description="Rules")
    def rules_summary(self, obj: IntegrityFlag) -> str:
        return ", ".join(obj.rules_triggered) if obj.rules_triggered else "—"