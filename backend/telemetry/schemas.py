"""
Pydantic schemas for the Telemetry ingestion API.

Design goals
------------
• EventIn        — validates a single event item inside a batch.
• BatchIngestIn  — the top-level request body: one session reference +
                   a non-empty list of events, bounded at MAX_BATCH_SIZE
                   to prevent runaway payloads.
• IngestSummary  — lightweight success response (no ORM data echoed back
                   to the client — keeps the response payload minimal on
                   high-frequency endpoints).
• ErrorDetail    — standardised error shape reused across error responses.

Validation rules enforced at the schema layer (before any DB touch)
-------------------------------------------------------------------
• event_type     — must be one of the EventType enum values.
• timestamp      — must be a timezone-aware datetime; naive datetimes are
                   rejected to prevent silent UTC misinterpretation.
• payload        — free-form dict, capped at MAX_PAYLOAD_KEYS to guard
                   against oversized documents accidentally or maliciously
                   submitted.
• events list    — min 1, max MAX_BATCH_SIZE (default 500).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated, Any

from ninja import Schema
from pydantic import Field, field_validator, model_validator

from .models import EventType

# ---------------------------------------------------------------------------
# Tuneable limits — adjust via settings or env without touching schema logic
# ---------------------------------------------------------------------------
MAX_BATCH_SIZE: int = 500
MAX_PAYLOAD_KEYS: int = 50


# ---------------------------------------------------------------------------
# Event item schema
# ---------------------------------------------------------------------------

class EventIn(Schema):
    """
    A single client-side event submitted inside a batch.

    Fields
    ------
    event_type : str
        Must match one of the EventType choices
        (keystroke, paste_attempt, copy_attempt, idle, focus_lost,
        focus_gained, tab_switch, mouse_leave, custom).

    timestamp : datetime
        Client-side UTC time of the event.  Must be timezone-aware.
        Naive datetimes are rejected — callers must append 'Z' or a
        UTC offset (e.g. "2024-06-01T12:00:00.123456Z").

    payload : dict[str, Any]
        Arbitrary per-event data.  Examples:
          keystroke     → {"key": "a", "target_id": "answer-box"}
          paste_attempt → {"target_id": "answer-box", "char_count": 412}
          idle          → {"duration_ms": 30000}
          tab_switch    → {"to_url": "https://..."}
        Capped at MAX_PAYLOAD_KEYS top-level keys.
    """

    event_type: str = Field(
        ...,
        description=f"One of: {', '.join(EventType.values)}",
        examples=["keystroke", "paste_attempt", "idle"],
    )
    timestamp: datetime = Field(
        ...,
        description="Client-side UTC timestamp. Must be timezone-aware.",
        examples=["2024-06-01T14:22:05.123456Z"],
    )
    payload: dict[str, Any] = Field(
        default_factory=dict,
        description="Arbitrary event data. Max 50 top-level keys.",
    )

    @field_validator("event_type")
    @classmethod
    def validate_event_type(cls, v: str) -> str:
        valid = EventType.values
        if v not in valid:
            raise ValueError(
                f"Invalid event_type '{v}'. Must be one of: {', '.join(valid)}."
            )
        return v

    @field_validator("timestamp")
    @classmethod
    def require_aware_datetime(cls, v: datetime) -> datetime:
        if v.tzinfo is None or v.utcoffset() is None:
            raise ValueError(
                "timestamp must be timezone-aware (e.g. '2024-06-01T12:00:00Z'). "
                "Naive datetimes are not accepted."
            )
        return v

    @field_validator("payload")
    @classmethod
    def cap_payload_size(cls, v: dict) -> dict:
        if len(v) > MAX_PAYLOAD_KEYS:
            raise ValueError(
                f"payload exceeds maximum of {MAX_PAYLOAD_KEYS} top-level keys "
                f"(got {len(v)})."
            )
        return v


# ---------------------------------------------------------------------------
# Batch request schema
# ---------------------------------------------------------------------------

class BatchIngestIn(Schema):
    """
    Top-level request body for POST /api/telemetry/ingest.

    Fields
    ------
    session_id : str
        UUID of an existing SessionLog.  The client is responsible for
        creating the session first (via POST /api/telemetry/sessions).

    events : list[EventIn]
        Ordered list of events to persist.  Must contain at least one
        event and at most MAX_BATCH_SIZE events per request.
        Clients should flush on: buffer reaching 200 events, 5-second
        timer, or page-unload (navigator.sendBeacon).
    """

    session_id: Annotated[str, Field(..., description="UUID of an existing SessionLog.")]
    events: Annotated[
        list[EventIn],
        Field(
            ...,
            min_length=1,
            max_length=MAX_BATCH_SIZE,
            description=f"1–{MAX_BATCH_SIZE} events per request.",
        ),
    ]

    @model_validator(mode="after")
    def events_not_empty(self) -> "BatchIngestIn":
        # Belt-and-suspenders: min_length on the Field already enforces this,
        # but the explicit validator gives a cleaner error message.
        if not self.events:
            raise ValueError("events list must contain at least one event.")
        return self


# ---------------------------------------------------------------------------
# Response schemas
# ---------------------------------------------------------------------------

class IngestSummary(Schema):
    """
    Returned on a successful batch ingest.

    Deliberately minimal — echoing back inserted IDs at high frequency
    would bloat response payloads and offer little client-side value.
    """

    session_id: str = Field(..., description="Session the events were attached to.")
    accepted: int = Field(..., description="Number of EventLog rows created.")
    status: str = Field(default="ok")


class ErrorDetail(Schema):
    """Standardised error envelope for 4xx / 5xx responses."""

    detail: str
    code: str = Field(default="error")
