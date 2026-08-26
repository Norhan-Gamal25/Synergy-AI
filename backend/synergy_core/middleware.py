"""
Custom middleware for Synergy AI.

SelectiveCsrfMiddleware
-----------------------
Skips CSRF enforcement on all /api/* paths by marking the request as
exempt before Django's CsrfViewMiddleware can reject it.
The REST API is protected by session authentication (django_auth) instead.
Admin and all other non-API paths retain full CSRF protection.
"""

from django.middleware.csrf import CsrfViewMiddleware


class SelectiveCsrfMiddleware(CsrfViewMiddleware):
    def process_request(self, request):
        if request.path.startswith("/api/"):
            setattr(request, "_dont_enforce_csrf_checks", True)
        return super().process_request(request)

    def process_view(self, request, callback, callback_args, callback_kwargs):
        if request.path.startswith("/api/"):
            return None
        return super().process_view(request, callback, callback_args, callback_kwargs)
