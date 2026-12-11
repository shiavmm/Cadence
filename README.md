# Cadence — AI-Powered Smart Task Management & Daily Planning System

Cadence is a personal productivity workspace that combines deterministic task prioritization, conflict-free daily time-blocking, smart deadline reminders, productivity analytics, and a grounded AI assistant.

## Architecture

- **Frontend (`frontend/`)**: React 18, TypeScript, Tailwind CSS, React Router, Recharts, Lucide Icons.
- **Backend (`backend/`)**: Python FastAPI, SQLAlchemy 2.x, Pydantic v2, PyJWT + PBKDF2-HMAC authentication.
- **Database**: Zero-config SQLite (`backend/cadence.db`) by default, with full PostgreSQL / Supabase schema compatibility via `DATABASE_URL` and `backend/schema.sql`.
- **AI & Planning Engines (`backend/app/services/`)**:
  - `priority_engine.py`: Deterministic multi-factor scoring (deadline proximity, importance 1–5, effort/slack ratio, dependency graph blocking/blocked-by, current workload vs. daily capacity) with human-readable priority rationales (`Critical`, `High`, `Medium`, `Low`).
  - `schedule_engine.py`: Dependency-aware, non-overlapping interval-packing scheduler that respects working hours, preserves pinned blocks, inserts focus breaks and midday lunch, and rolls over unfinished blocks.
  - `reminder_engine.py`: Syncs overdue alerts, approaching deadlines, immediate-attention tasks, upcoming schedule blocks, and schedule-change notifications with user preferences.
  - `ai_service.py`: Grounded natural-language assistant supporting natural task creation, focus advice, urgency ranking, rescheduling, and free-time task fitting. Uses OpenAI or Gemini when an API key is configured, and falls back to a clearly labeled **Demo AI Mode (Rule-Grounded Engine)** when no API key is present.

## Application Pages

1. **Login & Registration** (`/login`, `/register`) — JWT auth with one-click Demo Account sign-in.
2. **Dashboard / Overview** (`/`) — Personalized greeting, daily progress bar, today's schedule preview, priority queue with explanations, upcoming deadlines, and AI daily recommendations.
3. **My Tasks** (`/tasks`) — Search, multi-criteria filtering (status, priority, category), sorting, inline status cycling, dependency badges, and priority explanation toggle.
4. **Task Creation & Editing** (`/tasks/new`, `/tasks/:id/edit`, plus Quick Add modal) — Full task form with dependencies, tags, estimated time, and importance.
5. **Daily Schedule** (`/schedule`) — Hourly timeline, one-click optimized generation, rollover of unfinished blocks, manual time editing, pinning, and placing unscheduled tasks.
6. **Calendar View** (`/calendar`) — Month and week views synchronized with task deadlines and scheduled blocks.
7. **AI Assistant** (`/assistant`) — Conversational interface grounded in live database state with interactive task/schedule cards and explicit Live/Demo AI mode badge.
8. **Productivity Analytics** (`/analytics`) — Completion rate, completed/pending/overdue counts, 7-day productivity trend chart, and category time allocation chart.
9. **User Settings** (`/settings`) — Working hours, focus limits, break intervals, smart reminder rules, custom categories, and AI engine status.

## Getting Started & Accounts

- Click **Create an account** (`/register`) to sign up with your own name, email, and password. Every new account starts with a completely clean workspace (no dummy data).
- Optional: if you ever want to populate a sample workspace (`alex@cadence.app` / `demo1234`) for a quick demonstration, you can run `seed_demo_data` from `backend/app/seed.py`.

## Setup & Running Locally

### 1. Backend (FastAPI)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
uvicorn app.main:app --reload --port 8000
```

The API will be available at `http://127.0.0.1:8000` (interactive docs at `http://127.0.0.1:8000/docs`).

### 2. Frontend (Vite + React)

Open a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173` in your browser. Vite automatically proxies `/api/*` requests to `http://127.0.0.1:8000`.

## Environment Variables (`backend/.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///./cadence.db` | SQLAlchemy connection string (supports SQLite or PostgreSQL/Supabase) |
| `JWT_SECRET` | dev fallback | Secret key used to sign JWT access tokens |
| `JWT_EXPIRE_HOURS` | `72` | Access token lifetime in hours |
| `OPENAI_API_KEY` | *(empty)* | Optional OpenAI API key to enable Live AI Mode |
| `OPENAI_MODEL` | `gpt-4o-mini` | OpenAI model used when `OPENAI_API_KEY` is set |
| `GEMINI_API_KEY` | *(empty)* | Optional Gemini API key to enable Live AI Mode |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini model used when `GEMINI_API_KEY` is set |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed origins |

> When neither `OPENAI_API_KEY` nor `GEMINI_API_KEY` is configured, Cadence operates in **Demo AI Mode**, clearly indicated in the AI Assistant and Settings pages.
