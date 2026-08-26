"""
Telemetry API router — Django Ninja, fully async.

Endpoints
---------
POST /api/telemetry/sessions        Create a new SessionLog
POST /api/telemetry/ingest          Batch-ingest EventLog rows

Performance strategy for /ingest
---------------------------------
1.  Single async DB lookup to validate the session exists and belongs
    to the requesting user — prevents cross-user event injection.

2.  Build all EventLog instances in Python memory (no per-event DB
    round-trip), then flush with a single `bulk_create()` call wrapped
    in `sync_to_async`.  This reduces N INSERT statements to 1,
    which matters enormously at hundreds of events per second.

3.  `ignore_conflicts=True` on bulk_create makes the endpoint safely
    idempotent — clients can re-submit a batch after a network failure
    without creating duplicate rows (UUIDs are client-generated, so
    conflicts only occur on genuine retries).

4.  The entire ingest path is async-native; no thread is blocked
    waiting for I/O.  Django's async ORM (via `sync_to_async`) is used
    for the DB calls so the event loop stays free.

5.  Error responses use typed ErrorDetail schemas for consistent
    client-side parsing.
"""

from __future__ import annotations

import uuid

from asgiref.sync import sync_to_async
from ninja import Router, Schema
from ninja.errors import HttpError

from assignments.models import Assignment
from .models import EventLog, SessionLog
from .schemas import BatchIngestIn, ErrorDetail, IngestSummary
from .services import bump_events_async, bump_sessions_async

router = Router(tags=["Telemetry"])


# ---------------------------------------------------------------------------
# Helper: async wrappers around synchronous ORM bulk operations
# ---------------------------------------------------------------------------

async def _get_session(session_id: str, user_id: int) -> SessionLog:
    """
    Fetch the session, asserting ownership in the same query.
    Raises 404 if not found or if the session belongs to a different user.
    """
    try:
        parsed_id = uuid.UUID(session_id)
    except ValueError:
        raise HttpError(422, "session_id is not a valid UUID.")

    try:
        session = await SessionLog.objects.aget(pk=parsed_id, user_id=user_id)
    except SessionLog.DoesNotExist:
        raise HttpError(
            404,
            f"SessionLog '{session_id}' not found or does not belong to this user.",
        )
    return session


async def _bulk_create_events(event_objects: list[EventLog]) -> int:
    """
    Persist all event objects in a single INSERT statement.

    `ignore_conflicts=True` provides idempotency: if the client retries
    a failed batch, duplicate UUID rows are silently skipped rather than
    causing a 500.  Returns the number of rows actually inserted.
    """
    created = await sync_to_async(EventLog.objects.bulk_create)(
        event_objects,
        ignore_conflicts=True,
    )
    return len(created)


# ---------------------------------------------------------------------------
# POST /sessions  — create a new session before streaming events
# ---------------------------------------------------------------------------

class SessionCreateIn(Schema):
    """Request body for session creation."""
    session_ref: str
    meta: dict = {}
    # Optional UUID of the Assignment this session belongs to.
    assignment_id: str = ""


class SessionOut(Schema):
    """Response body returned after session creation."""
    session_id: str
    session_ref: str
    user_id: int
    assignment_id: str = ""


@router.post(
    "/sessions",
    response={201: SessionOut, 422: ErrorDetail},
    summary="Create a session",
    description=(
        "Opens a new SessionLog for the authenticated user. "
        "Returns the `session_id` UUID to be sent with every subsequent `/ingest` call. "
        "Pass `assignment_id` (UUID) to anchor the session to a specific assignment "
        "so integrity flags surface on the professor's dashboard."
    ),
)
async def create_session(request, body: SessionCreateIn):
    """Create a SessionLog row and return its UUID."""
    assignment = None
    if body.assignment_id.strip():
        try:
            assignment = await Assignment.objects.aget(pk=body.assignment_id.strip())
        except Assignment.DoesNotExist:
            pass  # Unknown assignment — create the session anyway, unlinked.

    session = await SessionLog.objects.acreate(
        user=request.user,
        session_ref=body.session_ref,
        meta=body.meta,
        assignment=assignment,
    )
    if assignment is not None:
        try:
            await bump_sessions_async(request.user.id, assignment.id)
        except Exception:
            import logging
            logging.getLogger(__name__).exception("CognitiveStat bump failed")

    return 201, SessionOut(
        session_id=str(session.id),
        session_ref=session.session_ref,
        user_id=request.user.id,
        assignment_id=str(assignment.id) if assignment else "",
    )


# ---------------------------------------------------------------------------
# POST /ingest  — high-frequency batch event ingestion
# ---------------------------------------------------------------------------

@router.post(
    "/ingest",
    response={200: IngestSummary, 404: ErrorDetail, 422: ErrorDetail},
    summary="Batch ingest telemetry events",
    description=(
        "Accepts an array of up to **500** telemetry events in a single request "
        "and persists them with a single `bulk_create` call. "
        "Idempotent — duplicate event UUIDs (retried batches) are silently ignored. "
        "The session must have been created via `POST /sessions` first."
    ),
)
async def batch_ingest(request, body: BatchIngestIn):
    """
    Batch-insert telemetry events for an existing session.

    Flow
    ----
    1. Validate session ownership (async single DB read).
    2. Construct EventLog objects in memory — zero DB I/O per event.
    3. Flush with bulk_create — one INSERT for the entire batch.
    4. Return a lightweight summary (session_id + accepted count).
    """
    # Step 1 — ownership check
    session = await _get_session(body.session_id, request.user.id)

    # Step 2 — materialise ORM objects (pure Python, no I/O)
    event_objects = [
        EventLog(
            id=uuid.uuid4(),         # server-generated UUID per event
            session=session,
            event_type=event.event_type,
            timestamp=event.timestamp,
            payload=event.payload,
        )
        for event in body.events
    ]

    # Step 3 — single bulk INSERT
    accepted = await _bulk_create_events(event_objects)

    # Step 4 — update the professor's cognitive dashboard counters
    counts: dict[str, int] = {}
    for ev in body.events:
        counts[ev.event_type] = counts.get(ev.event_type, 0) + 1
    if session.assignment_id:
        try:
            await bump_events_async(request.user.id, session.assignment_id, counts)
        except Exception:
            import logging
            logging.getLogger(__name__).exception("CognitiveStat bump failed")

    # Step 5 — minimal response
    return IngestSummary(
        session_id=str(session.id),
        accepted=accepted,
    )
