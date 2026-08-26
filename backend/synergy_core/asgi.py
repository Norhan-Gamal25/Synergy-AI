"""
ASGI config for synergy_core project.
"""

import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "synergy_core.settings")

application = get_asgi_application()
