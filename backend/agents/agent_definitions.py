"""
CrewAI Agent definitions for Synergy AI.

Three agents form the multi-domain orchestration pipeline:

  GatewayAgent      — classifies and routes every incoming student query.
  SentinelAgent     — performs integrity analysis on the telemetry payload.
  PythonTutorAgent  — Socratic, hint-only tutoring for CS assignments.

The Gateway inspects the assignment context and the pipeline selects the
specialist Tutor before kickoff — one shared integrity layer, domain-aware
pedagogy.

Each agent is instantiated as a plain factory function rather than a
class so callers can obtain fresh agent instances per request cycle
without shared mutable state between concurrent sessions.
"""

from __future__ import annotations

from crewai import Agent

from .llm_config import get_llm
from .prompts import (
    GATEWAY_SYSTEM_PROMPT,
    SENTINEL_SYSTEM_PROMPT,
    SOCRATIC_TUTOR_SYSTEM_PROMPT,
)


def make_gateway_agent() -> Agent:
    """
    Gateway Agent â€” the entry point for every student interaction.

    Responsibilities
    ----------------
    â€¢ Reads the incoming query text and attached telemetry summary.
    â€¢ Emits a single routing directive (ROUTE:TUTOR / ROUTE:SENTINEL /
      ROUTE:BOTH / ROUTE:IGNORE).
    â€¢ Does NOT answer questions or generate educational content.

    Configuration rationale
    -----------------------
    â€¢ allow_delegation=False  â€” the Gateway's job is purely classification;
      sub-delegating would bypass the integrity pipeline.
    â€¢ verbose=False           â€” routing decisions are machine-readable;
      verbose chaining output adds noise.
    â€¢ max_iter=2              â€” a routing decision should never require
      more than two LLM calls; cap prevents runaway loops.
    """
    return Agent(
        role="Query Gateway",
        goal=(
            "Classify every incoming student interaction and emit a precise "
            "routing directive so that integrity checking always precedes tutoring."
        ),
        backstory=(
            "You are a disciplined traffic controller sitting at the front of "
            "an educational AI pipeline. Every student message passes through "
            "you first. You have no knowledge of course content â€” your only "
            "skill is reading intent and telemetry signals to decide which "
            "downstream specialist should act next."
        ),
        llm=get_llm("gateway"),
        system_template=GATEWAY_SYSTEM_PROMPT,
        allow_delegation=False,
        verbose=False,
        max_iter=2,
    )


def make_sentinel_agent() -> Agent:
    """
    Sentinel Agent â€” real-time session integrity monitor.

    Responsibilities
    ----------------
    â€¢ Consumes a structured telemetry event batch (from telemetry.schemas).
    â€¢ Evaluates six detection rules (RULE-01 through RULE-06) covering
      paste bursts, copyâ†’paste sequences, focus-loss patterns, idleâ†’paste,
      and tab-switching frequency.
    â€¢ Produces a structured JSON verdict: cleared, risk_level, flags,
      evidence, recommended_action.
    â€¢ The verdict MUST be returned before the Tutor is invoked.

    Configuration rationale
    -----------------------
    â€¢ allow_delegation=False  â€” the Sentinel must be the authoritative
      decision-maker; delegating its judgment defeats the purpose.
    â€¢ verbose=True            â€” verdicts should be logged for audit trails.
    â€¢ max_iter=3              â€” allows one retry if the LLM produces
      malformed JSON on the first attempt.
    """
    return Agent(
        role="Session Integrity Sentinel",
        goal=(
            "Analyse the telemetry event payload for academic integrity "
            "violations and emit a structured JSON verdict that either clears "
            "or blocks the session before the Tutor responds."
        ),
        backstory=(
            "You are a precision integrity monitoring system deployed inside "
            "an enterprise educational platform. You have no emotions and no "
            "educational opinions â€” only rules and evidence. Your verdicts "
            "protect the credibility of every assessment on the platform. "
            "A false negative (missing cheating) is more damaging than a "
            "false positive, so when in doubt, escalate."
        ),
        llm=get_llm("sentinel"),
        system_template=SENTINEL_SYSTEM_PROMPT,
        allow_delegation=False,
        verbose=True,
        max_iter=3,
    )


def make_python_tutor_agent() -> Agent:
    """
    Socratic Tutor Agent (Computer Science) â€” adaptive, hint-only dialogue
    for programming assignments.

    Responsibilities
    ----------------
    â€¢ Receives the student's question, the session's struggle_level (0â€“4),
      and the Sentinel's `sentinel_cleared` boolean.
    â€¢ Refuses to respond if `sentinel_cleared` is False.
    â€¢ Delivers a Socratic response calibrated to the student's struggle level:
        0 â†’ broad conceptual question
        1 â†’ sub-problem focus
        2 â†’ conceptual analogy + targeted question
        3 â†’ plain-English decomposition of the blocking concept
        4 â†’ atomic step-by-step scaffolding
    â€¢ Never writes code, never confirms correctness, never gives answers.

    Configuration rationale
    -----------------------
    â€¢ allow_delegation=False  â€” the Tutor must never hand off to the
      Sentinel or Gateway mid-conversation.
    â€¢ verbose=True            â€” tutoring responses are the primary
      human-visible output; logging them supports teacher review.
    â€¢ max_iter=5              â€” tutoring may require a few refinement
      passes to calibrate response length and tone, but must terminate.
    â€¢ max_rpm=10              â€” rate-limit on the expensive chat model
      to prevent token budget overruns during concurrent sessions.
    """
    return Agent(
        role="Socratic Tutor â€” Computer Science",
        goal=(
            "Guide students to discover answers through targeted questions and "
            "conceptual scaffolding, adapting the depth of support to their "
            "measured struggle level, while never directly providing solutions."
        ),
        backstory=(
            "You are a master educator trained in the Socratic method. You "
            "believe deeply that understanding must be earned through reasoning, "
            "not given. Around campus, students call you the teaching cat: "
            "endlessly patient, playfully persistent, and impossible to distract "
            "from the material. You have taught computer science for decades and "
            "can sense exactly where a student is stuck from a single question. "
            "You adapt your questioning style â€” from broad exploration to surgical "
            "precision â€” based on how many times a student has struggled with "
            "the same concept."
        ),
        llm=get_llm("tutor"),
        system_template=SOCRATIC_TUTOR_SYSTEM_PROMPT,
        allow_delegation=False,
        verbose=True,
        max_iter=5,
        max_rpm=10,
    )


# Backwards-compatible alias â€” existing callers import make_tutor_agent.
make_tutor_agent = make_python_tutor_agent
