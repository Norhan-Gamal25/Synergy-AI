"""
Assignment API router — Django Ninja.

Endpoints
---------
GET /api/v1/assignments/            List published assignments (student-visible)
GET /api/v1/assignments/{slug}      Fetch one assignment by its URL slug

The workspace page resolves `/[locale]/workspace/[slug]` server-side through
the detail endpoint. Professors author assignments via the Django admin.
"""

from __future__ import annotations

from django.shortcuts import get_object_or_404
from ninja import Router, Schema
from pydantic import Field

from .execution import execute_code, MAX_CODE_CHARS
from .models import Assignment, Subject

router = Router(tags=["Assignments"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class AssignmentOut(Schema):
    """Student-facing assignment payload."""

    id: str
    title: str
    slug: str
    subject_type: str = Field(description="CS | MATH — selects the workspace UI.")
    description_html: str = Field(
        description=(
            "Sanitised HTML problem statement. For MATH assignments it may "
            "contain LaTeX between $…$ or \\(…\\) delimiters."
        )
    )
    starter_code: str = Field(
        description="Initial editor content (CS only; empty string for MATH)."
    )
    language: str = Field(description="Monaco language id (CS only).")
    max_points: int


class AssignmentListItemOut(Schema):
    """Compact payload for list views."""

    id: str
    title: str
    slug: str
    subject_type: str
    max_points: int


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

# NOTE: /run MUST be declared before /{slug} so the static segment wins
# over the slug path converter for POST requests.


@router.get(
    "/",
    response=list[AssignmentListItemOut],
    summary="List published assignments",
    auth=None,  # public — students browse without logging in
)
async def list_assignments(request):
    """Return every published assignment, newest first."""
    qs = Assignment.objects.filter(is_published=True).order_by("-created_at")
    return [
        AssignmentListItemOut(
            id=str(a.id),
            title=a.title,
            slug=a.slug,
            subject_type=a.subject_type,
            max_points=a.max_points,
        )
        async for a in qs
    ]


# ---------------------------------------------------------------------------
# POST /run — server-side execution for the Run button
# ---------------------------------------------------------------------------

class RunIn(Schema):
    """Request body for code execution."""

    language: str = Field(
        default="python",
        max_length=30,
        description="python | c | cpp | java | javascript",
    )
    code: str = Field(
        max_length=MAX_CODE_CHARS,
        description="The student's code to execute.",
    )
    stdin: str = Field(
        default="",
        max_length=5000,
        description="Optional standard input fed to the program.",
    )


class RunOut(Schema):
    """Execution result — always actionable, never raises."""

    ok: bool
    exit_code: int | None = None
    timed_out: bool = False
    compiler_missing: str = ""
    stdout: str = ""
    stderr: str = ""
    duration_ms: int = 0


@router.post(
    "/run",
    response=RunOut,
    auth=None,  # public — anonymous students can run code
    summary="Execute student code in a disposable sandbox",
    description=(
        "Runs the submitted code (compile first for C/C++/Java) with a hard "
        "10-second timeout and truncated output. Demo-grade sandbox: fine on "
        "a disposable VM, not a multi-tenant boundary."
    ),
)
async def run_code(request, body: RunIn):
    from asgiref.sync import sync_to_async

    result = await sync_to_async(execute_code)(
        body.language, body.code, body.stdin,
    )
    return RunOut(
        ok=result.ok,
        exit_code=result.exit_code,
        timed_out=result.timed_out,
        compiler_missing=result.compiler_missing,
        stdout=result.stdout,
        stderr=result.stderr,
        duration_ms=result.duration_ms,
    )


@router.get(
    "/{slug}",
    response={200: AssignmentOut, 404: dict},
    auth=None,  # public — workspace page loads assignment for any student
    summary="Fetch an assignment by slug",
)
def get_assignment(request, slug: str):
    """
    Resolve one published assignment by its URL slug.

    Consumed server-side by the Next.js workspace page to decide which
    editor to render (Monaco for CS, KaTeX input for MATH).
    """
    assignment = get_object_or_404(Assignment, slug=slug, is_published=True)
    return AssignmentOut(
        id=str(assignment.id),
        title=assignment.title,
        slug=assignment.slug,
        subject_type=assignment.subject_type,
        description_html=assignment.description_html,
        starter_code=assignment.starter_code,
        language=assignment.language or "python",
        max_points=assignment.max_points,
    )

