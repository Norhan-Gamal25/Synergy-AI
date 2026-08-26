"""
Interactive terminal tutor — Synergy AI's answer to CS50's `ddb`.

Usage (from the project root):

    python manage.py tutor                                  # Python tutor
    python manage.py tutor --language c                     # C tutor    python manage.py tutor --language javascript \\
        --assignment cs-js-parentheses                      # anchor telemetry
    python manage.py tutor --email student@synergy.ai       # pick the student

Every line you type runs through the full multi-agent pipeline
(Gateway -> Sentinel -> Teaching Cat) exactly like the web workspace,
so paste-detection, struggle-level scaling, and integrity refusals all
apply here too.

Exit with :q, quit, Ctrl+C, or Ctrl+D.
"""

from __future__ import annotations

import uuid

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from agents.crew import run_pipeline
from assignments.models import Assignment
from telemetry.models import SessionLog

_CAT_BANNER = r"""
   /\_/\    Synergy Tutor — the teaching cat
  ( o.o )   subject : {subject}
   > ^ <    session : {session}
            student : {email}
  Type a question and press Enter. ':q' to quit.
"""


class Command(BaseCommand):
    help = "Chat with the Synergy AI teaching cat from the terminal."

    def add_arguments(self, parser):
        parser.add_argument(
            "--email",
            default="student@synergy.ai",
            help="Student account to attribute the session to.",
        )
        parser.add_argument(
            "--language",
            default="python",
            help="Assignment programming language (CS): python | c | cpp | java | javascript.",
        )
        parser.add_argument(
            "--assignment",
            default="",
            help="Optional assignment slug to anchor telemetry (e.g. cs-c-mario).",
        )

    def handle(self, *args, **options):
        user_model = get_user_model()
        try:
            user = user_model.objects.get(email=options["email"])
        except user_model.DoesNotExist:
            raise CommandError(
                f"No user '{options['email']}'. Run `python manage.py seed_demo` first."
            )

        assignment = None
        if options["assignment"]:
            try:
                assignment = Assignment.objects.get(slug=options["assignment"])
            except Assignment.DoesNotExist:
                self.stdout.write(self.style.WARNING(
                    f"Assignment '{options['assignment']}' not found — session unanchored."
                ))

        session = SessionLog.objects.create(
            user=user,
            session_ref=f"cli-{uuid.uuid4().hex[:8]}",
            meta={"source": "cli"},
            assignment=assignment,
        )

        language = options["language"]
        self.stdout.write(_CAT_BANNER.format(
            subject=f"CS / {language}",
            session=str(session.id)[:8],
            email=user.email,
        ))

        struggle_level = 0
        while True:
            try:
                query = input("\nYou > ").strip()
            except (EOFError, KeyboardInterrupt):
                self.stdout.write("\nCat curls up for a nap. Goodbye.")
                break

            if not query:
                continue
            if query.lower() in {":q", ":quit", "quit", "exit"}:
                self.stdout.write("Cat curls up for a nap. Goodbye.")
                break

            self.stdout.write("Cat is thinking… (first reply can take ~30-60s on free tiers)")
            result = run_pipeline(
                student_query=query,
                session_id=str(session.id),
                struggle_level=struggle_level,
                telemetry_summary="Terminal session — no browser telemetry captured.",
                telemetry_events=[],
                language=language,
            )

            if not result.cleared:
                # Mirror the web workspace: escalate scaffolding after a block.
                struggle_level = min(struggle_level + 1, 4)
                self.stdout.write(self.style.ERROR(
                    f"[Sentinel {result.risk_level} | {result.recommended_action}]"
                ))

            self.stdout.write(f"\nCat > {result.tutor_response}\n")
