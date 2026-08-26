"""
Assignment models for Synergy AI.

Architecture
------------
Assignment — one professor-authored task. Computer Science is the core focus:

    CS   → Monaco code editor + Code Socratic Tutor

The telemetry layer, Sentinel rules, and integrity pipeline monitor all student actions.
"""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models
from django.utils.text import slugify


class Subject(models.TextChoices):
    """Assignment domains. Computer Science is the platform's focus."""

    COMPUTER_SCIENCE = "CS", "Computer Science"


class Language(models.TextChoices):
    """Programming languages the platform supports for CS assignments."""

    PYTHON = "python", "Python"
    C = "c", "C"
    CPP = "cpp", "C++"
    JAVA = "java", "Java"
    JAVASCRIPT = "javascript", "JavaScript"


class Assignment(models.Model):
    """
    A single professor-authored assignment (coding challenge or math problem).

    Fields
    ------
    title            Human-readable name shown in the student UI.
    slug             URL-safe unique identifier used by the workspace route:
                     /[locale]/workspace/[sessionRef] where sessionRef == slug.
    subject_type     CS | MATH — selects editor, tutor persona, and routing.
    description_html Sanitised HTML problem statement. For MATH assignments
                     the HTML may embed LaTeX between $...$ / \\(...\\)
                     delimiters; the client renders it with KaTeX.
    starter_code     Initial editor content (CS only; blank for MATH).
    language         Monaco language id for CS assignments (e.g. "python").
    max_points       Total points the assignment is worth.
    created_by       Professor who authored the assignment.
    is_published     Only published assignments are visible to students.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    title = models.CharField(max_length=255)
    slug = models.SlugField(unique=True, max_length=255, db_index=True)

    subject_type = models.CharField(
        max_length=10,
        choices=Subject.choices,
        default=Subject.COMPUTER_SCIENCE,
        db_index=True,
    )

    description_html = models.TextField(
        help_text=(
            "HTML problem statement."
        )
    )

    # CS-specific fields
    starter_code = models.TextField(blank=True, default="")
    language = models.CharField(
        max_length=30,
        choices=Language.choices,
        blank=True,
        default=Language.PYTHON,
        help_text="Programming language for CS assignments — drives the editor "
                  "and the tutor's language-aware guidance.",
    )

    max_points = models.PositiveIntegerField(default=100)

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assignments",
        help_text="Professor who authored this assignment.",
    )

    is_published = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Assignment"
        verbose_name_plural = "Assignments"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["subject_type", "is_published"]),
        ]

    def save(self, *args, **kwargs):
        if not self.slug:
            base = slugify(self.title)[:240] or "assignment"
            slug = base
            counter = 2
            while Assignment.objects.filter(slug=slug).exclude(pk=self.pk).exists():
                slug = f"{base}-{counter}"
                counter += 1
            self.slug = slug
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"[{self.subject_type}] {self.title}"


class LectureMaterial(models.Model):
    """
    A professor-uploaded lecture document (PDF) grounding the tutor in
    their specific curriculum — the RAG source of truth.

    On save, the PDF is extracted into LectureChunk rows (~800-char,
    paragraph-aware chunks) which the agent pipeline retrieves against
    at question time. No external vector DB required for the prototype:
    retrieval uses lexical scoring (see retrieve_lecture_context).
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    assignment = models.ForeignKey(
        Assignment,
        on_delete=models.CASCADE,
        related_name="materials",
        db_index=True,
    )

    title = models.CharField(max_length=255, help_text='e.g. "Week 3: While Loops"')
    file = models.FileField(upload_to="lectures/%Y/%m/")
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="lecture_materials",
    )

    # Extraction status
    processed = models.BooleanField(default=False)
    chunk_count = models.PositiveIntegerField(default=0)
    extraction_error = models.TextField(blank=True, default="")

    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Lecture Material"
        verbose_name_plural = "Lecture Materials"
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        # Extract once, after the file exists on disk.
        if self.file and not self.processed:
            self._extract()

    def _extract(self) -> None:
        try:
            from pypdf import PdfReader

            reader = PdfReader(self.file.open("rb"))
            pages_text = []
            for page in reader.pages:
                text = page.extract_text() or ""
                if text.strip():
                    pages_text.append(text)

            full_text = "\n".join(pages_text)
            LectureChunk.objects.filter(material=self).delete()

            chunks = []
            buf: list[str] = []
            size = 0
            CHUNK_TARGET = 800
            for para in full_text.replace("\r\n", "\n").split("\n\n"):
                para = para.strip()
                if not para:
                    continue
                if size + len(para) > CHUNK_TARGET and buf:
                    chunks.append("\n".join(buf))
                    buf, size = [], 0
                buf.append(para)
                size += len(para)
            if buf:
                chunks.append("\n".join(buf))

            LectureChunk.objects.bulk_create(
                [LectureChunk(material=self, index=i, content=c) for i, c in enumerate(chunks)]
            )
            self.chunk_count = len(chunks)
            self.processed = True
            self.extraction_error = ""

            # Index into the vector store (ChromaDB). Lexical retrieval over
            # the relational chunks remains as an automatic fallback.
            if chunks:
                from .retrieval import upsert_chunks_to_chroma

                indexed = upsert_chunks_to_chroma(
                    assignment_id=str(self.assignment_id),
                    material_title=self.title,
                    chunk_ids=[f"{self.id}::{i}" for i in range(len(chunks))],
                    contents=chunks,
                )
                if not indexed:
                    # Not fatal — lexical search still works.
                    self.extraction_error = (
                        "warning: ChromaDB unavailable; using lexical fallback"
                    )
        except Exception as exc:  # surface admin-visible, never block upload
            self.extraction_error = f"{type(exc).__name__}: {exc}"
        finally:
            super().save(update_fields=["chunk_count", "processed", "extraction_error"])

    def __str__(self) -> str:
        return f"{self.title} ({self.assignment.slug})"


class LectureChunk(models.Model):
    """One retrievable slice of an uploaded lecture PDF."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    material = models.ForeignKey(
        LectureMaterial,
        on_delete=models.CASCADE,
        related_name="chunks",
        db_index=True,
    )
    index = models.PositiveIntegerField(default=0)
    content = models.TextField()

    class Meta:
        verbose_name = "Lecture Chunk"
        verbose_name_plural = "Lecture Chunks"
        ordering = ["material_id", "index"]
        indexes = [
            models.Index(fields=["material", "index"]),
        ]

    def __str__(self) -> str:
        return f"{self.material.title}[{self.index}]"
