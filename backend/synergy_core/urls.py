"""
URL configuration for synergy_core.
"""

from django.contrib import admin
from django.urls import path

from synergy_core.api import api

urlpatterns = [
    # Django Admin
    path("admin/", admin.site.urls),

    # Synergy AI REST API  →  /api/v1/...
    # Swagger UI  →  /api/v1/docs
    # ReDoc       →  /api/v1/redoc
    # OpenAPI     →  /api/v1/openapi.json
    path("api/v1/", api.urls),
]
