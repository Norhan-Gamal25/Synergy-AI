"""
Django Ninja endpoints that bridge the Telemetry ingest layer
to the Synergy AI multi-agent Crew pipeline.

Routes
------
POST /api/v1/agents/ask       — low-level pipeline call (session_id required)
POST /api/v1/agents/chat      — high-level chat call (code + message together)

POST /api/ai/chat             — same as /agents/chat but mounted at the path
                                the Next.js ChatInterface component expects.
                                Registered via a second router in synergy_core/api.py.

Flow  (both endpoints share the same pipeline)
----
1. Client submits a student question + the session_id of an active SessionLog.
2. This view fetches the last N EventLog rows for that session from the DB.
3. Serialises them into the dict format the Sentinel expects.
4. Builds a plain-English telemetry summary for the Gateway.
5. Calls `run_pipeline(...)` — the Crew executes sequentially:
       Gateway → Sentinel → Tutor
6. Returns a typed response: route, cleared flag, risk level, and tutor text.

The /chat endpoint additionally accepts `code` (the student's current editor
state) and merges it into the student_query so the Tutor has full context.
It surfaces a `sentinel_flag` boolean to simplify client-side conditional
rendering of the integrity warning UI.

This file is intentionally thin. All agent logic lives in agents/.
"""

from __future__ import annotations

import asyncio
from typing import Any

from asgiref.sync import sync_to_async
from ninja import Router, Schema
from pydantic import Field

from agents.crew import PipelineResult, run_pipeline
from assignments.retrieval import retrieve_lecture_context
from telemetry.models import EventLog, IntegrityFlag, SessionLog
from telemetry.services import bump_pipeline_async

router = Router(tags=["Agents"])

# How many recent events to send to the Sentinel per request.
SENTINEL_EVENT_WINDOW = 100

# Risk levels that constitute a professor-visible integrity violation.
FLAGGED_RISK_LEVELS = ("MEDIUM", "HIGH", "CRITICAL")


# ---------------------------------------------------------------------------
# Request / Response schemas
# ---------------------------------------------------------------------------

class AskRequest(Schema):
    """Request body for the /ask endpoint."""

    session_id: str = Field(..., description="UUID of an active SessionLog.")
    student_query: str = Field(
        ...,
        min_length=1,
        max_length=4000,
        description="The student's question or code submission.",
    )
    struggle_level: int = Field(
        default=0,
        ge=0,
        le=4,
        description="Number of prior failed attempts on this concept (0–4).",
    )
    language: str = Field(
        default="python",
        max_length=30,
        description="Assignment programming language: python | c | cpp | java | javascript.",
    )


class AskResponse(Schema):
    """Structured pipeline result returned to the client."""

    session_id: str
    route: str
    cleared: bool
    risk_level: str
    recommended_action: str
    flags: list[str]
    tutor_response: str


# ---------------------------------------------------------------------------
# /chat — request / response schemas
# ---------------------------------------------------------------------------

class ChatRequest(Schema):
    """
    Request body for the /chat endpoint.

    Accepts the student's free-text message and their current editor
    code in a single payload.  Both fields are forwarded to the
    pipeline as a combined student_query.
    """

    session_id: str = Field(..., description="UUID of an active SessionLog.")
    message: str = Field(
        ...,
        min_length=1,
        max_length=2000,
        description="The student's natural-language question or comment.",
    )
    code: str = Field(
        default="",
        max_length=20_000,
        description="Current contents of the student's code editor (may be empty).",
    )
    struggle_level: int = Field(
        default=0,
        ge=0,
        le=4,
        description="Number of prior failed attempts on this concept (0–4).",
    )
    language: str = Field(
        default="python",
        max_length=30,
        description=(
            "Assignment programming language: python | c | cpp | java | "
            "javascript — makes the tutor reason in the right syntax."
        ),
    )


class ChatResponse(Schema):
    """
    Response shape returned by the /chat endpoint.

    Designed for direct consumption by the ChatInterface client component.
    The `sentinel_flag` field is a simplified boolean that the UI can check
    without inspecting risk_level strings.
    """

    session_id: str
    tutor_response: str = Field(
        description="Socratic tutor reply, or a refusal message if blocked.",
    )
    sentinel_flag: bool = Field(
        description=(
            "True when the Sentinel detected an integrity violation "
            "(risk_level is MEDIUM, HIGH, or CRITICAL). "
            "The client MUST render the integrity warning UI when this is True."
        ),
    )
    risk_level: str = Field(
        description="Raw risk level string: NONE | LOW | MEDIUM | HIGH | CRITICAL.",
    )
    recommended_action: str = Field(
        description="ALLOW | WARN_STUDENT | NOTIFY_TEACHER | LOCK_SESSION.",
    )
    flags: list[str] = Field(
        description="Triggered Sentinel rule IDs (e.g. ['RULE-01', 'RULE-03']).",
    )


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

async def _fetch_recent_events(session: SessionLog) -> list[dict[str, Any]]:
    """Return the last SENTINEL_EVENT_WINDOW events for the session as dicts."""
    events = await sync_to_async(
        lambda: list(
            EventLog.objects.filter(session=session)
            .order_by("-timestamp")[:SENTINEL_EVENT_WINDOW]
            .values("event_type", "timestamp", "payload")
        )
    )()
    # Reverse so they are chronological for the Sentinel
    return list(reversed(events))


def _build_telemetry_summary(events: list[dict[str, Any]]) -> str:
    """
    Build a one-paragraph plain-English summary of the telemetry batch
    for the Gateway's consumption.
    """
    if not events:
        return "No telemetry events recorded for this session window."

    counts: dict[str, int] = {}
    for ev in events:
        counts[ev["event_type"]] = counts.get(ev["event_type"], 0) + 1

    parts = [f"{count} {etype} event(s)" for etype, count in counts.items()]
    return (
        f"Last {len(events)} events in session: {', '.join(parts)}. "
        f"Window spans {events[0]['timestamp']} → {events[-1]['timestamp']}."
    )


# ---------------------------------------------------------------------------
# Shared pipeline runner — called by both /ask and /chat
# ---------------------------------------------------------------------------

async def _run(
    *,
    session_id: str,
    student_query: str,
    struggle_level: int,
    language: str = "python",
    user,
) -> tuple[SessionLog, PipelineResult]:
    """
    Validate session ownership, fetch telemetry, and run the Crew pipeline.

    After a successful run, any MEDIUM-or-above Sentinel verdict is persisted
    as an IntegrityFlag row so the professor's Django-admin dashboard keeps a
    durable, filterable record across every subject.

    Returns (session, result) so callers can build their own response shapes.
    Raises HttpError on ownership / UUID failures so Django Ninja renders
    the correct HTTP status automatically.
    """
    import uuid as _uuid
    from ninja.errors import HttpError


    try:
        session_uuid = _uuid.UUID(session_id)
    except ValueError:
        raise HttpError(422, "session_id is not a valid UUID.")

    try:
        session = await SessionLog.objects.aget(pk=session_uuid, user=user)
    except SessionLog.DoesNotExist:
        raise HttpError(404, f"Session '{session_id}' not found.")

    events = await _fetch_recent_events(session)
    summary = _build_telemetry_summary(events)

    # RAG: ground the tutor in the professor's uploaded lecture notes.
    # Resolve the lazy FK *inside* the sync wrapper — touching
    # session.assignment directly from async context raises
    # SynchronousOnlyOperation.
    assignment_id = session.assignment_id

    def _retrieve_lectures() -> str:
        if not assignment_id:
            return ""
        from assignments.models import Assignment
        try:
            assignment = Assignment.objects.get(pk=assignment_id)
        except Assignment.DoesNotExist:
            return ""
        return retrieve_lecture_context(assignment, student_query)

    lecture_context = await sync_to_async(_retrieve_lectures)()

    result: PipelineResult = await asyncio.get_event_loop().run_in_executor(
        None,
        lambda: run_pipeline(
            student_query=student_query,
            session_id=session_id,
            struggle_level=struggle_level,
            telemetry_summary=summary,
            telemetry_events=events,
            language=language,
            lecture_context=lecture_context,
        ),
    )

    flagged = result.risk_level in FLAGGED_RISK_LEVELS

    # -----------------------------------------------------------------------
    # Persist professor-visible integrity flags (MEDIUM risk and above).
    # Fire-and-forget correctness: if persistence fails the student response
    # still returns — flag loss is logged, never surfaced to the client.
    # -----------------------------------------------------------------------
    if flagged:
        try:
            await IntegrityFlag.objects.acreate(
                session=session,
                user=user,
                risk_level=result.risk_level,
                recommended_action=result.recommended_action,
                rules_triggered=result.flags,
                evidence=result.sentinel_verdict.get("evidence", {}),
                route=result.route,
                struggle_level=struggle_level,
                query_excerpt=student_query[:500],
            )
        except Exception:
            import logging
            logging.getLogger(__name__).exception(
                "Failed to persist IntegrityFlag for session %s", session_id,
            )

    # Cognitive dashboard: every pipeline run is one "ask".
    if session.assignment_id:
        try:
            await bump_pipeline_async(
                user.id,
                session.assignment_id,
                struggle_level=struggle_level,
                flagged=flagged,
            )
        except Exception:
            import logging
            logging.getLogger(__name__).exception(
                "CognitiveStat pipeline update failed for session %s", session_id,
            )

    return session, result


# ---------------------------------------------------------------------------
# POST /ask — low-level endpoint (original contract, unchanged)
# ---------------------------------------------------------------------------

@router.post(
    "/ask",
    response=AskResponse,
    summary="Submit a student query to the multi-agent pipeline",
    description=(
        "Fetches the session's recent telemetry, runs it through the Sentinel "
        "integrity check, then — if cleared — routes the query to the Socratic "
        "Tutor. Returns the verdict and tutor response in a single call."
    ),
)
async def ask(request, body: AskRequest):
    _session, result = await _run(
        session_id=body.session_id,
        student_query=body.student_query,
        struggle_level=body.struggle_level,
        language=body.language,
        user=request.user,
    )
    return AskResponse(
        session_id=body.session_id,
        route=result.route,
        cleared=result.cleared,
        risk_level=result.risk_level,
        recommended_action=result.recommended_action,
        flags=result.flags,
        tutor_response=result.tutor_response,
    )


# ---------------------------------------------------------------------------
# POST /chat — high-level endpoint consumed by ChatInterface
# ---------------------------------------------------------------------------

@router.post(
    "/chat",
    response=ChatResponse,
    summary="Chat endpoint for the ChatInterface component",
    description=(
        "Accepts the student's message and their current code editor state "
        "in one payload. Merges both into a single student_query for the "
        "pipeline, then returns a ChatResponse with `sentinel_flag=True` "
        "whenever cheating is detected (MEDIUM risk or above). "
        "Also mounted at /api/ai/chat via a dedicated router in synergy_core/api.py."
    ),
)
async def chat(request, body: ChatRequest):
    # Combine the free-text message and the code snapshot into one query.
    # The Tutor and Sentinel both benefit from having the full code context.
    if body.code.strip():
        combined_query = (
            f"{body.message}\n\n"
            f"Current code:\n```\n{body.code}\n```"
        )
    else:
        combined_query = body.message

    _session, result = await _run(
        session_id=body.session_id,
        student_query=combined_query,
        struggle_level=body.struggle_level,
        language=body.language,
        user=request.user,
    )

    # sentinel_flag is True for any risk level that warrants a student warning.
    # NONE and LOW are considered acceptable; MEDIUM and above trigger the flag.
    sentinel_flag = result.risk_level in ("MEDIUM", "HIGH", "CRITICAL")

    return ChatResponse(
        session_id=body.session_id,
        tutor_response=result.tutor_response,
        sentinel_flag=sentinel_flag,
        risk_level=result.risk_level,
        recommended_action=result.recommended_action,
        flags=result.flags,
    )
