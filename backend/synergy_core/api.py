"""
Central Django Ninja API instance for Synergy AI.

All feature routers are imported and wired here, then the single
`api` object is mounted in urls.py.  Every endpoint handler may be
declared `async def` to benefit from Django's async request handling.
"""

from ninja import NinjaAPI
from ninja.security import django_auth

# ---------------------------------------------------------------------------
# Global API instance
# ---------------------------------------------------------------------------
# `auth=django_auth` protects all routes by default; individual endpoints
# can override with `auth=None` to make them public (e.g. token endpoints).
# ---------------------------------------------------------------------------
api = NinjaAPI(
    title="Synergy AI API",
    version="1.1.0",
    description=(
        "Multi-domain academic assignment platform (Computer Science & "
        "Mathematics) — async REST API powered by Django Ninja."
    ),
    auth=django_auth,
    urls_namespace="api",
)

# ---------------------------------------------------------------------------
# Health-check — public, no auth required
# ---------------------------------------------------------------------------
@api.get("/health", auth=None, tags=["System"], summary="Health check")
async def health_check(request):
    """
    Returns 200 OK when the application is running.
    Safe to poll from load-balancer probes.
    """
    return {"status": "ok", "platform": "Synergy AI"}


# ---------------------------------------------------------------------------
# Feature routers
# ---------------------------------------------------------------------------
from telemetry.api import router as telemetry_router
from agents.api import router as agents_router
from users.api import router as auth_router
from assignments.api import router as assignments_router

api.add_router("/auth/", auth_router)
api.add_router("/telemetry/", telemetry_router)
api.add_router("/agents/", agents_router)
api.add_router("/assignments/", assignments_router)

# /api/ai/chat — path alias expected by the Next.js ChatInterface component.
# The handler is the same `chat` view that lives in agents/api.py; we just
# re-mount it under a second prefix so both URL shapes work simultaneously:
#   POST /api/v1/agents/chat   ← used by TutorChat / internal callers
#   POST /api/v1/ai/chat       ← used by ChatInterface (matches /api/ai/chat
#                                 via the Next.js rewrite in next.config.ts)
from ninja import Router as _Router
from agents.api import chat as _chat_handler, ChatRequest, ChatResponse

_ai_router = _Router(tags=["AI"])
_ai_router.add_api_operation(
    "/chat",
    ["POST"],
    _chat_handler,
    response=ChatResponse,
    summary="Chat alias — /api/ai/chat",
    description=(
        "Path alias for POST /api/v1/agents/chat. "
        "Consumed by the ChatInterface Next.js component."
    ),
)
api.add_router("/ai/", _ai_router)

# As new apps grow, add them here, e.g.:
#   from courses.api import router as courses_router
#   api.add_router("/courses/", courses_router)
# ---------------------------------------------------------------------------
