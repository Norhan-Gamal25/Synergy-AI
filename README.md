<div align="center">

# Synergy AI — The Socratic Learning Engine

**An AI Teaching Assistant that scales a professor's reach, prevents AI-assisted cheating, and builds true student capability.**

`Django 5` · `Django Ninja (async)` · `CrewAI` · `IBM watsonx / Groq` · `ChromaDB` · `PostgreSQL` · `Next.js` · `Monaco` · `Docker`

</div>

---

## 1. The Problem

Professors are living the worst version of the *future of work*: students solve take-home assignments with ChatGPT in seconds, and grading has turned into AI-output detection duty. Generic chatbots give answers; universities need **validated human effort**.

## 2. The Solution — a Business Process Orchestration System for the classroom

Synergy AI deploys an **AI Co-Worker** into the learning workflow:

| Actor | What Synergy AI does for them |
|---|---|
| **Professor** | Authors assignments & uploads lecture PDFs; the platform grades integrity, computes each student's **True Capability Score**, and escalates cheating automatically |
| **Student** | Codes in a guardrailed Monaco workspace; a Socratic tutor grounded in *their professor's own notes* guides them — in English or Arabic — and never solves the assignment |
| **Institution** | Restores the credibility of take-home assessment in the Generative-AI era |

### Graceful Degradation — the core innovation

The tutor mathematically scales its help to the student's **struggle level (0–4)**:

```
L0  broad conceptual question            "What does this function return in the base case?"
L1  narrow to a sub-problem              "What happens to `i` at each iteration?"
L2  trace THEIR code with real values    "Trace your loop with nums = [2,7] by hand…"
L3  name the exact blocking line         "Line 7 calls len() every iteration — why?"
L4  atomic step-by-step scaffolding      one step at a time, no advancement without proof
```

Struggling students get *more* help, not less — while the Sentinel ensures the struggle is genuine. Effort is validated, not just compliance.

## 3. Architecture

```text
┌─────────────────────────── Browser ───────────────────────────┐
│  Next.js (App Router) — /[locale]/workspace/[assignment]      │
│   • Monaco editor      • paste interception (3 layers)        │
│   • KaTeX/RTL i18n     • telemetry buffer → batched ingest    │
└──────────────┬────────────────────────────┬───────────────────┘
               │ /api/* (Next rewrite)      │ server-side fetch
┌──────────────▼────────────────────────────▼───────────────────┐
│                Django 5 + Django Ninja (async)                │
│  /api/v1/auth          session auth, roles ADMIN/TEACHER/STUDENT
│  /api/v1/assignments   CRUD + POST /run (sandboxed execution)
│  /api/v1/telemetry     sessions + 500-event batch ingest
│  /api/v1/ai/chat       ──► multi-agent pipeline ◄──
│  Django Admin          professor portal: assignments, RAG PDFs,
│                         Integrity Flags, True Capability Score
│                                                                        │
│  ai_engine (CrewAI, sequential):                                      │
│    Gateway ──► Sentinel ──► Teaching-Cat Tutor                        │
│                  │              ▲                                     │
│           telemetry events   ChromaDB lecture RAG                     │
│                                                                        │
│  PostgreSQL        SQLite(dev)      watsonx Granite / Groq Llama      │
└────────────────────────────────────────────────────────────────────────┘
```

### The multi-agent pipeline

| Agent | Role |
|---|---|
| **Gateway** | Classifies intent (tutor / sentinel / both) and names the domain specialist |
| **Sentinel Agent** | Analyses the last 100 telemetry events against 6 rules — paste bursts (≥3/60s ⇒ CRITICAL), copy→paste sequences, focus-loss during typing, idle-then-paste — and emits a JSON verdict: `ALLOW / WARN_STUDENT / NOTIFY_TEACHER / LOCK_SESSION`. MEDIUM+ verdicts are persisted as durable `IntegrityFlag` rows |
| **Socratic Tutor** | Language-aware (Python/C/C++/Java/JS), bilingual (EN/AR), grounded in the professor's uploaded lecture notes via ChromaDB retrieval. Traces code line-by-line, names the buggy line, explains the missing concept — never writes the fix |

## 4. The Professor / Student workflow

```text
PROFESSOR (Django Admin)                      STUDENT (Next.js)
─────────────────────────                     ──────────────────
1. Create assignment (language, starter)  ──► 1. Opens /en/workspace/<slug>
2. Upload "Week 3: While Loops" PDF  ─┐       2. Types solution in Monaco
3. Monitor:                            │       3. Ctrl+V pasted? → blocked,
   • True Capability Score per student │          alerted, flagged upstream
   • Integrity Flags feed (live)  ◄────┤       4. Asks tutor in EN or AR;
   • Telemetry event streams           │          gets hints scaled 0–4,
                                       │          grounded in lecture PDF ─┘
4. Intervene where TCS drops  ◄────────┘
```

## 5. Repository layout

```
.
├── docker-compose.yml        # postgres + backend + frontend orchestration
├── .env.example              # deployment environment template
├── backend/
│   ├── Dockerfile
│   ├── requirements.txt
│   ├── manage.py
│   ├── synergy_core/         # settings (Postgres via DATABASE_URL), ASGI, Ninja API root
│   ├── users/                # custom User model (ADMIN / TEACHER(PROFESSOR) / STUDENT)
│   ├── assignments/          # assignments, sandboxed runner, lecture RAG (ChromaDB)
│   ├── telemetry/            # SessionLog / EventLog / IntegrityFlag / CognitiveStat
│   └── agents/               # CrewAI pipeline, prompts, provider-agnostic LLM layer
└── frontend/
    ├── Dockerfile
    ├── app/[locale]/…        # en/ar routing, RTL, login, workspace
    ├── components/           # CodeWorkspace (Monaco + paste shield), ChatInterface
    └── lib/                  # i18n dictionaries, telemetry buffer, API hooks
```

## 6. Quickstart

### Docker (production-shaped, one command)

```bash
# 1. Configure
cp .env.example .env            # set GROQ_API_KEY (free) or WATSONX_* keys
cp backend/.env.example backend/.env

# 2. Launch
docker compose up -d --build

# 3. Seed demo assignments (no accounts are created) — once
docker compose exec backend python manage.py seed_demo

# 4. Open http://localhost:3000/en/register and create your accounts:
#    • Choose "Professor" for your instructor login (lands in the console)
#    • Choose "Student" for learner logins
#    Optionally set TEACHER_SIGNUP_CODE in .env first to require an
#    invite code for professor signups.
```

| URL | What |
|---|---|
| http://localhost:3000 | Landing + registration + student workspace |
| http://localhost:3000/admin | Professor console (same domain — proxied) |
| http://localhost:8000/api/v1/docs | OpenAPI / Swagger |

> The backend container runs migrations automatically on boot. Seed data is intentionally a manual step.

### Local development (no Docker)

```bash
# Backend — SQLite fallback keeps this friction-free
cd backend
python -m venv ../.venv && ..\.venv\Scripts\activate     # POSIX: source ../.venv/bin/activate
pip install -r requirements.txt
copy .env.example .env                                   # set a GROQ_API_KEY here
python manage.py migrate && python manage.py seed_demo
python manage.py runserver

# Frontend
cd frontend
npm install
copy .env.example .env.local
npm run dev                                              # http://localhost:3000
```

Terminal-only tutoring (CS50-ddb style):

```bash
python manage.py tutor --language python --assignment cs-two-sum
```

## 7. Security posture & honest limits

- Session-cookie auth; CSRF enforced on Django admin, selectively relaxed only for the session-authenticated JSON API
- Paste interception is defence-in-depth (DOM capture → keydown → command override) but **client-side controls are never absolute**; the Sentinel's behavioural analytics are the real integrity layer
- `/run` executes student code in a throwaway temp directory with a hard 10s timeout — appropriate behind university SSO on disposable VMs, **not** a multi-tenant security boundary
- Set strong `SECRET_KEY`, `DEBUG=False`, and unique `POSTGRES_PASSWORD` before any real deployment

## 8. Roadmap

- Virtual labs for Physics/Chemistry (the `subject_type` discriminator already generalises)
- Watsonx embeddings for multilingual RAG recall (lexical fallback already ships)
- Live test-runner with per-assignment unit tests feeding partial credit into the Capability Score

---

<div align="center"><em>Synergy AI — validating human effort in the age of generative AI.</em></div>
