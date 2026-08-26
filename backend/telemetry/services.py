"""
Analytics service — upserts CognitiveStat rows for the professor dashboard.

Called from the telemetry ingest path (event counters) and from the agent
pipeline (asks, struggle, integrity flags). All helpers are synchronous
and meant to be wrapped in sync_to_async by async callers.
"""

from __future__ import annotations

from asgiref.sync import sync_to_async

from .models import CognitiveStat


def _get_row(user_id: int, assignment_id) -> CognitiveStat | None:
    if assignment_id is None:
        return None
    # get_or_create — every anchored interaction materialises its row.
    stat, _created = CognitiveStat.objects.get_or_create(
        user_id=user_id,
        assignment_id=assignment_id,
    )
    return stat


def _save_row(stat: CognitiveStat) -> None:
    stat.recompute()
    stat.save()


def bump_sessions(user_id: int, assignment_id) -> None:
    stat = _get_row(user_id, assignment_id)
    if stat is None:
        return
    stat.sessions_count += 1
    _save_row(stat)


def bump_events(user_id: int, assignment_id, event_counts: dict[str, int]) -> None:
    """
    Apply per-type deltas from one ingested batch.

    event_counts maps event_type -> count for THIS batch only.
    Keystrokes are throttled client-side (~2/s), so raw counts stay sane.

    paste_small (benign tier) is deliberately NOT scored — small copies are
    normal coding. They remain visible in the EventLog admin for transparency.
    """
    stat = _get_row(user_id, assignment_id)
    if stat is None:
        return

    stat.keystrokes += event_counts.get("keystroke", 0)
    stat.paste_attempts += event_counts.get("paste_attempt", 0)  # LARGE tier only
    stat.copy_attempts += event_counts.get("copy_attempt", 0)
    stat.focus_lost += event_counts.get("focus_lost", 0)
    stat.tab_switches += event_counts.get("tab_switch", 0)
    _save_row(stat)


def bump_pipeline(
    user_id: int,
    assignment_id,
    *,
    struggle_level: int = 0,
    flagged: bool = False,
) -> None:
    """Apply one pipeline-run's effects: an ask, its struggle level, flags."""
    stat = _get_row(user_id, assignment_id)
    if stat is None:
        return
    stat.asks += 1
    stat.max_struggle_level = max(stat.max_struggle_level, int(struggle_level))
    if flagged:
        stat.integrity_flags += 1
    _save_row(stat)


# ── Async wrappers for Django Ninja async views ─────────────────────────────

bump_events_async = sync_to_async(bump_events)
bump_sessions_async = sync_to_async(bump_sessions)
bump_pipeline_async = sync_to_async(bump_pipeline)
