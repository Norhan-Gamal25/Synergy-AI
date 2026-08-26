"""
Synergy AI — Multi-Agent Crew orchestrator.

This module is the single public interface for the agent pipeline.
Django views, Ninja API endpoints, and test harnesses all call:

    from agents.crew import run_pipeline

    result = run_pipeline(
        student_query="Why does my loop run one extra time?",
        session_id="3fa85f64-5717-4562-b3fc-2c963f66afa6",
        struggle_level=2,
        telemetry_summary="One paste_attempt event (char_count=12) detected.",
        telemetry_events=[
            {
                "event_type": "paste_attempt",
                "timestamp": "2024-06-01T14:22:05Z",
                "payload": {"char_count": 12, "target_id": "answer-box"},
            }
        ],
    )

    print(result.tutor_response)    # Socratic response or refusal
    print(result.sentinel_verdict)  # Parsed JSON dict
    print(result.route)             # "ROUTE:TUTOR" | "ROUTE:SENTINEL" | ...
    print(result.cleared)           # bool — was the session cleared?

Crew process
------------
CrewAI's `Process.sequential` is used: tasks execute strictly in order.
The `context` wiring on Task 2 and Task 3 (see tasks.py) ensures:
  ROUTING_TASK → SENTINEL_TASK → TUTOR_TASK

This guarantees the Sentinel always runs before the Tutor, regardless of
how the upstream caller invokes the pipeline.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass, field
from typing import Any

from crewai import Crew, Process

from .tasks import build_tasks

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Result dataclass — structured return value for callers
# ---------------------------------------------------------------------------

@dataclass
class PipelineResult:
    """
    Structured output from one complete pipeline run.

    Attributes
    ----------
    route           Routing directive from the Gateway (e.g. "ROUTE:BOTH").
    sentinel_verdict Parsed JSON dict from the Sentinel.
    cleared         Convenience bool extracted from sentinel_verdict.
    risk_level      Risk level string from sentinel_verdict.
    recommended_action Action string from sentinel_verdict.
    flags           List of triggered rule IDs.
    tutor_response  Final tutoring response (or refusal message).
    raw_outputs     Full list of raw CrewAI task output strings for debugging.
    """

    route: str = ""
    sentinel_verdict: dict[str, Any] = field(default_factory=dict)
    cleared: bool = False
    risk_level: str = "UNKNOWN"
    recommended_action: str = "UNKNOWN"
    flags: list[str] = field(default_factory=list)
    tutor_response: str = ""
    raw_outputs: list[str] = field(default_factory=list)


# ---------------------------------------------------------------------------
# Verdict parser
# ---------------------------------------------------------------------------

# Canonical recommended_action vocabulary (mirrors telemetry.SentinelAction).
_VALID_ACTIONS = {"ALLOW", "WARN_STUDENT", "NOTIFY_TEACHER", "LOCK_SESSION"}

# Fallback action per risk level when the LLM emits a non-canonical value
# (e.g. "BLOCK") so professor dashboards stay queryable.
_ACTION_BY_RISK = {
    "NONE": "ALLOW",
    "LOW": "ALLOW",
    "MEDIUM": "WARN_STUDENT",
    "HIGH": "NOTIFY_TEACHER",
    "CRITICAL": "LOCK_SESSION",
}


def _normalise_action(verdict: dict[str, Any]) -> str:
    """Coerce recommended_action onto the canonical vocabulary."""
    action = str(verdict.get("recommended_action", "")).upper().strip()
    if action in _VALID_ACTIONS:
        return action
    return _ACTION_BY_RISK.get(str(verdict.get("risk_level", "")).upper(), "WARN_STUDENT")


def _parse_sentinel_verdict(raw: str) -> dict[str, Any]:
    """
    Extract the JSON verdict from the Sentinel's raw output string.

    The Sentinel is instructed to return ONLY JSON, but defensive parsing
    handles cases where the LLM prepends/appends stray text.
    """
    raw = raw.strip()
    # Fast path: well-formed JSON
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        pass

    # Fallback: find the first {...} block
    start = raw.find("{")
    end = raw.rfind("}") + 1
    if start != -1 and end > start:
        try:
            return json.loads(raw[start:end])
        except json.JSONDecodeError:
            pass

    logger.error("Sentinel produced unparseable output: %s", raw[:300])
    # Safe default: block the session when verdict is unreadable
    return {
        "cleared": False,
        "risk_level": "CRITICAL",
        "flags": ["PARSE_ERROR"],
        "evidence": {"PARSE_ERROR": "Sentinel output could not be parsed as JSON."},
        "recommended_action": "LOCK_SESSION",
    }


# ---------------------------------------------------------------------------
# Main pipeline entry point
# ---------------------------------------------------------------------------

def run_pipeline(
    student_query: str,
    session_id: str,
    struggle_level: int,
    telemetry_summary: str,
    telemetry_events: list[dict[str, Any]],
    language: str = "python",
    lecture_context: str = "",
) -> PipelineResult:
    """
    Execute the full three-agent pipeline for one student interaction.

    Parameters
    ----------
    student_query       Raw text of the student's question or submission.
    session_id          UUID string of the active SessionLog.
    struggle_level      Integer 0–4 representing prior failed attempts.
    telemetry_summary   Short narrative of recent telemetry (for Gateway).
    telemetry_events    List of raw EventLog dicts from the last batch
                        (for Sentinel rule evaluation).
    language            Programming language of the assignment:
                        "python" | "c" | "cpp" | "java" | "javascript".
    lecture_context     Professor's retrieved lecture excerpts (RAG) to
                        ground the tutor; empty string when none match.

    Returns
    -------
    PipelineResult with all extracted fields populated.

    Raises
    ------
    Does not raise — all errors are caught, logged, and reflected in the
    returned PipelineResult (cleared=False on any internal error).
    """
    if not 0 <= struggle_level <= 4:
        raise ValueError(f"struggle_level must be 0–4, got {struggle_level}.")
    language = (language or "python").strip().lower()[:30]

    routing_task, sentinel_task, tutor_task, gateway, sentinel, tutor = build_tasks()

    crew = Crew(
        agents=[gateway, sentinel, tutor],
        tasks=[routing_task, sentinel_task, tutor_task],
        process=Process.sequential,
        verbose=True,
        # memory stays OFF: every request MUST be evaluated against its own
        # fresh telemetry batch. Short-term memory replayed stale verdicts
        # across requests (identical outputs on changed inputs) — fatal for
        # an integrity pipeline — and each memory write costs an extra LLM
        # call against tight rate limits.
        memory=False,
    )

    # Language-aware tutoring rules appended to Task 3 — the tutor must
    # reason in the assignment's syntax, idioms, and error formats.
    subject_rules = (
        f"SUBJECT-SPECIFIC RULES (Computer Science — {language}): "
        "The query may contain code in a fenced block — treat it as the "
        f"student's current editor state in {language}. Trace their logic "
        "line by line when helpful; name the exact line where a bug lives "
        "and explain the missing concept there, but NEVER write or repair "
        "their solution code. Reason in this language's idioms, standard "
        "library, and error-message formats."
    )

    inputs = {
        "student_query": student_query,
        "session_id": session_id,
        "struggle_level": struggle_level,
        "telemetry_summary": telemetry_summary,
        "telemetry_events": json.dumps(telemetry_events, default=str),
        # Programming language of the assignment
        "assignment_language": language,
        # Subject-specific tutoring rules appended to the tutor task
        "subject_rules": subject_rules,
        # Professor's lecture excerpts (RAG) — empty when nothing matched
        "lecture_context": lecture_context or "No lecture excerpts available.",
    }

    try:
        crew_output = crew.kickoff(inputs=inputs)
    except Exception as exc:
        logger.exception("Crew pipeline failed for session %s: %s", session_id, exc)
        return PipelineResult(
            cleared=False,
            risk_level="CRITICAL",
            recommended_action="LOCK_SESSION",
            tutor_response=(
                "An internal error occurred. Your session has been flagged for review."
            ),
        )

    # -----------------------------------------------------------------------
    # Parse task outputs
    # -----------------------------------------------------------------------
    task_outputs: list[str] = [
        str(getattr(t, "raw", "") or "") for t in crew_output.tasks_output
    ]

    route_raw = task_outputs[0] if len(task_outputs) > 0 else ""
    sentinel_raw = task_outputs[1] if len(task_outputs) > 1 else ""
    tutor_raw = task_outputs[2] if len(task_outputs) > 2 else ""

    # Extract the ROUTE:* label from the first line of the Gateway output
    route_line = route_raw.strip().splitlines()[0] if route_raw.strip() else "ROUTE:IGNORE"
    route = route_line.split("—")[0].strip()  # strip any inline justification

    verdict = _parse_sentinel_verdict(sentinel_raw)

    return PipelineResult(
        route=route,
        sentinel_verdict=verdict,
        cleared=bool(verdict.get("cleared", False)),
        risk_level=verdict.get("risk_level", "UNKNOWN"),
        recommended_action=_normalise_action(verdict),
        flags=verdict.get("flags", []),
        tutor_response=tutor_raw.strip(),
        raw_outputs=task_outputs,
    )
