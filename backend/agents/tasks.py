"""
CrewAI Task definitions for the Synergy AI agent pipeline.

Execution order (enforced via `context` chaining)
--------------------------------------------------

  Task 1 — ROUTING_TASK (Gateway)
    Reads student query + telemetry summary + ASSIGNMENT LANGUAGE.
    Emits ROUTE:* directive naming the domain specialist.
    No dependencies.

  Task 2 — SENTINEL_TASK (Sentinel)
    Consumes the full telemetry event batch.
    Emits a structured JSON integrity verdict.
    Depends on: ROUTING_TASK  (must know routing decision before acting).

  Task 3 — TUTOR_TASK (Socratic Tutor — Teaching Cat)
    Consumes student question + struggle_level + lecture excerpts.
    Receives Sentinel verdict via context; checks sentinel_cleared.
    Emits a Socratic tutoring response — OR a hard refusal if not cleared.
    Depends on: SENTINEL_TASK  (cleared/blocked verdict is a prerequisite).

The `context=[...]` parameter on each downstream task passes the FULL
output of the listed tasks into the agent's context window for that step.
This is how the Sentinel's verdict becomes visible to the Tutor without
any extra plumbing.

Input contract (passed to Crew.kickoff(inputs={...}))
------------------------------------------------------
  student_query       str   — the raw question or code submission
  session_id          str   — UUID of the active SessionLog
  struggle_level      int   — 0–4 from the session's attempt history
  telemetry_summary   str   — brief narrative from the ingest layer
  telemetry_events    list  — raw EventLog dicts from the last batch
  assignment_language str   — python | c | cpp | java | javascript
  lecture_context     str   — professor's retrieved lecture excerpts (RAG)
  subject_rules       str   — CS tutoring rules appended to Task 3
"""

from __future__ import annotations

from crewai import Task

from .agent_definitions import (
    make_gateway_agent,
    make_python_tutor_agent,
    make_sentinel_agent,
)

_SUBJECT_LABEL = "Computer Science (programming)"


def build_tasks() -> tuple[Task, Task, Task, object, object, object]:
    """
    Instantiate agents and their bound tasks for one pipeline run.

    Returns
    -------
    routing_task, sentinel_task, tutor_task,
    gateway_agent, sentinel_agent, tutor_agent

    The agents are returned alongside their tasks so the caller can
    assemble the Crew without re-instantiating agents.
    """
    gateway_agent = make_gateway_agent()
    sentinel_agent = make_sentinel_agent()
    tutor_agent = make_python_tutor_agent()

    # -----------------------------------------------------------------------
    # Task 1 — Routing
    # -----------------------------------------------------------------------
    routing_task = Task(
        description="""
Analyse the following student interaction and emit a routing directive.

ASSIGNMENT SUBJECT TYPE: CS (Computer Science — programming)

STUDENT QUERY:
{student_query}

TELEMETRY SUMMARY:
{telemetry_summary}

SESSION ID: {session_id}

Rules:
  - Inspect both the query text and the telemetry summary.
  - Emit ROUTE:TUTOR, ROUTE:SENTINEL, ROUTE:BOTH, or ROUTE:IGNORE.
  - When routing to TUTOR, your justification MUST name the specialist:
    "Python Tutor".
  - Follow the Gateway system prompt rules exactly.
  - Output must be at most two lines: the ROUTE label + one justification sentence.
        """.strip(),
        expected_output=(
            "A single routing directive on the first line, e.g.:\n"
            "  ROUTE:BOTH — Student submitted a large solution block "
            "coinciding with a paste_attempt telemetry event.\n"
            "Nothing else."
        ),
        agent=gateway_agent,
    )

    # -----------------------------------------------------------------------
    # Task 2 — Sentinel integrity check
    # Depends on routing_task so the Sentinel sees the Gateway's classification
    # and can include it in evidence context.
    # -----------------------------------------------------------------------
    sentinel_task = Task(
        description="""
Evaluate the telemetry event batch for this session and produce a structured
integrity verdict.

SESSION ID: {session_id}
TELEMETRY EVENTS (JSON list):
{telemetry_events}

Instructions:
  1. Apply ALL detection rules (RULE-01 through RULE-07) against every
     event in the list above. Respect paste tiering: small pastes are benign.
  2. Aggregate the triggered rules into a risk_level.
  3. Set `cleared` to true ONLY if risk_level is NONE or LOW.
  4. Set `recommended_action` according to the risk level.
  5. Return ONLY the JSON verdict object — no surrounding text.

The Gateway routing decision (from the previous step) is available in your
context. You may reference it in evidence if it corroborates a flag, but
it MUST NOT replace your own rule-based analysis.
        """.strip(),
        expected_output=(
            "A single valid JSON object matching this schema:\n"
            "{\n"
            '  "cleared": true,\n'
            '  "risk_level": "NONE",\n'
            '  "flags": [],\n'
            '  "evidence": {},\n'
            '  "recommended_action": "ALLOW"\n'
            "}\n"
            "No text before or after the JSON."
        ),
        agent=sentinel_agent,
        context=[routing_task],
    )

    # -----------------------------------------------------------------------
    # Task 3 — Socratic tutoring (Teaching Cat persona)
    # Depends on sentinel_task — the Tutor MUST see the cleared/blocked verdict
    # before composing any educational response.
    # -----------------------------------------------------------------------
    tutor_task = Task(
        description="""
Provide a Socratic tutoring response to the student's question.

ASSIGNMENT SUBJECT TYPE: CS (Computer Science — programming)
ASSIGNMENT PROGRAMMING LANGUAGE: {assignment_language}

STUDENT QUERY:
{student_query}

STRUGGLE LEVEL: {struggle_level} (integer 0–4)

SESSION ID: {session_id}

PROFESSOR'S LECTURE MATERIAL (retrieved for this question):
{lecture_context}
If these excerpts are relevant, GROUND your guidance in them and reference
them naturally (e.g. "your lecture notes cover exactly this…"). If they are
not relevant, ignore them silently — never fabricate lecture content.

SENTINEL VERDICT (from previous step — available in your context):
Read the `cleared` and `risk_level` fields from the Sentinel's JSON output.

MANDATORY PRE-CHECK:
  - If `cleared` is false in the Sentinel verdict: respond ONLY with the
    refusal message defined in your system prompt. Do not tutor. Stop.
  - If `cleared` is true: proceed with the tutoring response below.

GREETING HANDLER:
  - If the STUDENT QUERY is a pure greeting / pleasantry ("hello", "hi",
    "thanks"), your response MUST begin with the literal words "Meow meow!"
    followed by ONE warm sentence inviting them to ask about the assignment.
    Do not ask a follow-up question about course content.

TUTORING INSTRUCTIONS (when cleared=true):
  1. Read the student's question carefully.
  2. Identify the core concept they are struggling with.
  3. Select the correct response mode for struggle_level {struggle_level}
     as defined in your system prompt.
  4. Respond in the SAME LANGUAGE the student used (Arabic or English).
  5. Compose a response that asks exactly ONE question at the end.
  6. NEVER give the answer. NEVER repair the student's code for them.

{subject_rules}
        """.strip(),
        expected_output=(
            "If cleared=false:\n"
            "  Exactly the refusal message from the system prompt — no other content.\n\n"
            "If cleared=true:\n"
            "  A Socratic tutoring response (≤150 words for levels 0–2; "
            "≤200 words for levels 3–4) that:\n"
            "  • Addresses the student's specific question\n"
            "  • Is calibrated to struggle_level {struggle_level}\n"
            "  • Is written in the student's own language\n"
            "  • Ends with exactly one question\n"
            "  • Contains no direct answers and no repaired solution code"
        ),
        agent=tutor_agent,
        context=[sentinel_task],
    )

    return routing_task, sentinel_task, tutor_task, gateway_agent, sentinel_agent, tutor_agent
