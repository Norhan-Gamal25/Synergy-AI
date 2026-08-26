"""
Auth API endpoints for Synergy AI.

POST /api/v1/auth/register  — self-service account creation (STUDENT | TEACHER)
POST /api/v1/auth/login     — authenticate with email + password, set session cookie
POST /api/v1/auth/logout    — clear the session
GET  /api/v1/auth/me        — return current user info

Registration policy
-------------------
• Passwords run through Django's configured validators (length, common-password,
  numeric-only, user-attribute similarity).
• Role is chosen at signup: STUDENT or TEACHER (PROFESSOR).
• Optional gate: if the server sets TEACHER_SIGNUP_CODE, professor signups must
  supply it — lets institutions keep the teacher console invite-only while
  student signup stays open.
"""

from __future__ import annotations

from django.conf import settings
from django.contrib.auth import authenticate, login, logout, get_user_model
from django.core.exceptions import ValidationError
from django.contrib.auth.password_validation import validate_password
from ninja import Router, Schema
from pydantic import EmailStr, Field

from .models import Role

router = Router(tags=["Auth"])

User = get_user_model()


class LoginIn(Schema):
    email: str
    password: str


class RegisterIn(Schema):
    """Request body for self-service registration."""

    email: EmailStr = Field(description="Used as the login identifier.")
    full_name: str = Field(min_length=1, max_length=255)
    password: str = Field(min_length=8, max_length=128)
    role: str = Field(
        default=Role.STUDENT,
        description="Account type: STUDENT (default) or TEACHER (professor).",
    )
    teacher_code: str = Field(
        default="",
        description=(
            "Only required when the server enforces TEACHER_SIGNUP_CODE "
            "and role is TEACHER."
        ),
    )


class UserOut(Schema):
    id: int
    email: str
    full_name: str
    role: str


class MessageOut(Schema):
    message: str


@router.post("/register", response={201: UserOut, 400: MessageOut, 409: MessageOut}, auth=None)
def auth_register(request, body: RegisterIn):
    """
    Create an account and start an authenticated session immediately.

    Returns 201 with the session cookie set — clients can redirect straight
    into the product. Errors are human-readable for direct form display.
    """
    email = body.email.strip().lower()

    # ── Uniqueness ─────────────────────────────────────────────────────────
    if User.objects.filter(email__iexact=email).exists():
        return 409, {"message": "An account with this email already exists."}

    # ── Role policy ────────────────────────────────────────────────────────
    role = body.role.upper().strip()
    if role not in (Role.STUDENT, Role.TEACHER):
        return 400, {"message": "Role must be STUDENT or TEACHER."}

    required_code = getattr(settings, "TEACHER_SIGNUP_CODE", "")
    if role == Role.TEACHER and required_code and body.teacher_code.strip() != required_code:
        return 400, {"message": "Invalid professor access code."}

    # ── Password strength (Django validators) ──────────────────────────────
    try:
        validate_password(body.password)
    except ValidationError as exc:
        return 400, {"message": " ".join(exc.messages)}

    user = User.objects.create_user(
        email=email,
        password=body.password,
        full_name=body.full_name.strip(),
        role=role,
    )

    # Professors administer the platform (assignments, RAG materials,
    # integrity dashboard) through the Django-Admin console, which sits
    # behind is_staff. Students never receive it.
    if role == Role.TEACHER:
        user.is_staff = True
        user.save(update_fields=["is_staff"])

    # Auto-login: registration flows straight into the product.
    login(request, user)

    return 201, UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
    )


@router.post("/login", response={200: UserOut, 401: MessageOut}, auth=None)
def auth_login(request, body: LoginIn):
    user = authenticate(request, username=body.email, password=body.password)
    if user is None:
        return 401, {"message": "Invalid email or password."}
    login(request, user)
    return 200, UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
    )


@router.post("/logout", response={200: MessageOut})
def auth_logout(request):
    logout(request)
    return 200, {"message": "Logged out."}


@router.get("/me", response={200: UserOut, 401: MessageOut})
def auth_me(request):
    if not request.user.is_authenticated:
        return 401, {"message": "Not authenticated."}
    return 200, UserOut(
        id=request.user.id,
        email=request.user.email,
        full_name=request.user.full_name,
        role=request.user.role,
    )


# ---------------------------------------------------------------------------
# POST /guest-login — zero-friction student entry
# ---------------------------------------------------------------------------

class GuestLoginIn(Schema):
    """Student supplies only their display name — no password required."""
    display_name: str = Field(min_length=1, max_length=100, description="Student's display name.")


@router.post(
    "/guest-login",
    response={200: UserOut},
    auth=None,
    summary="Guest login — name only",
    description=(
        "Creates (or retrieves) a lightweight student account from a display name "
        "and immediately starts an authenticated session. No password required. "
        "Used by the student workspace to enable per-student telemetry and analytics "
        "without a registration flow."
    ),
)
def auth_guest_login(request, body: GuestLoginIn):
    """
    Upsert a guest student account from a display name.

    Strategy
    --------
    1. Normalise the name to a URL-safe slug (spaces → hyphens, lower-case).
    2. Derive a deterministic fake email: guest-<slug>@synergy.local
       This is never sent anywhere — it's just the unique DB key.
    3. get_or_create the User row — idempotent; the same name always returns
       the same account so returning students are recognised.
    4. Set the session cookie and return the user profile.
    """
    import re
    name = body.display_name.strip()
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60]
    email = f"guest-{slug}@synergy.local"

    user, _ = User.objects.get_or_create(
        email=email,
        defaults={
            "full_name": name,
            "role": Role.STUDENT,
            "is_active": True,
        },
    )
    # Ensure the display name stays current if the student types it differently.
    if user.full_name != name:
        user.full_name = name
        user.save(update_fields=["full_name"])

    # Log the student in — sets the Django session cookie.
    from django.contrib.auth import login as django_login
    user.backend = "django.contrib.auth.backends.ModelBackend"
    django_login(request, user)

    return 200, UserOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
    )
