"""
Django Admin registration for the assignments app.

Professors author CS assignments here.
"""

from django.contrib import admin

from .models import Assignment, LectureMaterial, Subject


class LectureMaterialInline(admin.TabularInline):
    """Upload lecture PDFs directly from the assignment page (RAG source)."""

    model = LectureMaterial
    extra = 1
    fields = ("title", "file", "processed", "chunk_count", "extraction_error")
    readonly_fields = ("processed", "chunk_count", "extraction_error")
    show_change_link = True


@admin.register(LectureMaterial)
class LectureMaterialAdmin(admin.ModelAdmin):
    list_display = ("title", "assignment", "processed", "chunk_count", "uploaded_by", "created_at")
    list_filter = ("processed", "assignment__subject_type")
    search_fields = ("title", "assignment__slug")
    readonly_fields = ("id", "processed", "chunk_count", "extraction_error", "created_at")


@admin.register(Assignment)
class AssignmentAdmin(admin.ModelAdmin):
    inlines = [LectureMaterialInline]

    list_display = (
        "title",
        "slug",
        "subject_badge",
        "language",
        "max_points",
        "created_by",
        "is_published",
        "created_at",
    )
    list_filter = ("subject_type", "language", "is_published", "created_at")
    search_fields = ("title", "slug", "description_html")
    readonly_fields = ("id", "slug", "created_at", "updated_at")

    fieldsets = (
        (None, {
            "fields": ("title", "slug", "subject_type", "max_points"),
        }),
        ("Content", {
            "fields": ("description_html",),
            "description": "HTML problem statement shown to students.",
        }),
        ("Editor Configuration", {
            "fields": ("starter_code", "language"),
            "classes": ("collapse",),
        }),
        ("Publication", {
            "fields": ("is_published", "created_by"),
        }),
        ("Metadata", {
            "fields": ("id", "created_at", "updated_at"),
            "classes": ("collapse",),
        }),
    )

    @admin.display(description="Subject", ordering="subject_type")
    def subject_badge(self, obj: Assignment) -> str:
        return Subject(obj.subject_type).label

    def save_model(self, request, obj, form, change):
        # Default the author to the professor creating it via admin.
        if not change and not obj.created_by_id:
            if request.user.is_authenticated:
                obj.created_by = request.user
        super().save_model(request, obj, form, change)
