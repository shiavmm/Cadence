import json
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.auth import hash_password
from app.models import ChatMessage, Task, TaskDependency, User, UserSettings
from app.services.priority_engine import recompute_user_priorities
from app.services.reminder_engine import evaluate_reminders
from app.services.schedule_engine import generate_daily_schedule


def seed_demo_data(db: Session) -> None:
    existing = db.query(User).filter(User.email == "alex@cadence.app").first()
    if existing:
        return

    now_local = datetime.now().astimezone()
    now_utc = now_local.astimezone(timezone.utc)
    today_str = now_local.strftime("%Y-%m-%d")

    user = User(
        name="Alex Mercer",
        email="alex@cadence.app",
        password_hash=hash_password("demo1234"),
    )
    db.add(user)
    db.flush()

    settings = UserSettings(
        user_id=user.id,
        work_start_time="09:00",
        work_end_time="18:00",
        daily_capacity_minutes=360,
        break_minutes=15,
        max_focus_minutes=90,
        reminders_enabled=True,
        deadline_lead_minutes=1440,
        pre_task_reminder_minutes=15,
        overdue_alerts_enabled=True,
        schedule_change_alerts_enabled=True,
        categories_json=json.dumps(
            ["Deep Work", "Academics", "Engineering", "Meetings", "Personal"]
        ),
    )
    db.add(settings)
    db.flush()

    def dt_offset(days: int, hour: int = 17, minute: int = 0) -> datetime:
        d = (now_local + timedelta(days=days)).replace(
            hour=hour, minute=minute, second=0, microsecond=0
        )
        return d.astimezone(timezone.utc)

    # Seed realistic tasks across active & completed states
    t_api = Task(
        user_id=user.id,
        title="Finalize REST API schema & error contracts",
        description="Lock endpoint payloads, validation rules, and HTTP status codes before frontend integration.",
        due_at=dt_offset(0, 18, 0),
        importance=5,
        estimated_minutes=90,
        category="Engineering",
        tags_json=json.dumps(["api", "architecture"]),
        status="In Progress",
        created_at=now_utc - timedelta(days=2),
    )
    t_ml = Task(
        user_id=user.id,
        title="Complete Machine Learning lab report",
        description="Run cross-validation experiments, export confusion matrices, and write methodology section.",
        due_at=dt_offset(1, 17, 0),
        importance=5,
        estimated_minutes=180,
        category="Academics",
        tags_json=json.dumps(["ml", "report"]),
        status="Pending",
        created_at=now_utc - timedelta(days=3),
    )
    t_client_sync = Task(
        user_id=user.id,
        title="Prepare sprint demo & stakeholder walkthrough",
        description="Outline completed milestones, live demo flow, and open risks for tomorrow's review.",
        due_at=dt_offset(1, 14, 0),
        importance=4,
        estimated_minutes=60,
        category="Meetings",
        tags_json=json.dumps(["demo", "slides"]),
        status="Pending",
        created_at=now_utc - timedelta(days=2),
    )
    t_frontend = Task(
        user_id=user.id,
        title="Implement schedule timeline drag & edit drawer",
        description="Connect schedule PATCH endpoint so users can adjust block times manually.",
        due_at=dt_offset(2, 19, 0),
        importance=4,
        estimated_minutes=120,
        category="Engineering",
        tags_json=json.dumps(["frontend", "ux"]),
        status="Pending",
        created_at=now_utc - timedelta(days=1),
    )
    t_expenses = Task(
        user_id=user.id,
        title="Submit monthly reimbursement receipts",
        description="Upload cloud hosting and conference travel invoices to finance portal.",
        due_at=dt_offset(-1, 17, 0),  # Intentionally 1 day overdue for realistic demo
        importance=3,
        estimated_minutes=30,
        category="Personal",
        tags_json=json.dumps(["admin"]),
        status="Pending",
        created_at=now_utc - timedelta(days=5),
    )
    t_reading = Task(
        user_id=user.id,
        title="Read Kahneman Ch. 4–5 & summarize notes",
        description="Extract key decision-making heuristics for study group discussion.",
        due_at=dt_offset(4, 20, 0),
        importance=2,
        estimated_minutes=45,
        category="Deep Work",
        tags_json=json.dumps(["reading", "notes"]),
        status="Pending",
        created_at=now_utc - timedelta(days=1),
    )
    t_cleanup = Task(
        user_id=user.id,
        title="Refactor seed script & archive old mock fixtures",
        description="Clean up legacy JSON test fixtures after migrating to SQLAlchemy.",
        due_at=dt_offset(6, 17, 0),
        importance=2,
        estimated_minutes=40,
        category="Engineering",
        tags_json=json.dumps(["cleanup"]),
        status="Pending",
        created_at=now_utc - timedelta(days=1),
    )

    # Completed tasks over past 6 days for rich Analytics charts
    completed_specs = [
        ("Design PostgreSQL database schema", 90, "Engineering", 5),
        ("Literature review on task prioritization", 75, "Academics", 4),
        ("Weekly team architecture sync", 45, "Meetings", 3),
        ("Draft user flow wireframes in Figma", 120, "Deep Work", 2),
        ("Set up CI lint and typecheck pipeline", 60, "Engineering", 1),
        ("Morning mobility & weekly review", 30, "Personal", 0),
    ]
    completed_objs = []
    for title, mins, cat, days_ago in completed_specs:
        comp_time = now_utc - timedelta(days=days_ago, hours=2)
        completed_objs.append(
            Task(
                user_id=user.id,
                title=title,
                description="Completed milestone.",
                due_at=comp_time + timedelta(hours=3),
                importance=4,
                estimated_minutes=mins,
                category=cat,
                tags_json=json.dumps(["completed"]),
                status="Completed",
                completed_at=comp_time,
                created_at=comp_time - timedelta(days=1),
            )
        )

    db.add_all([t_api, t_ml, t_client_sync, t_frontend, t_expenses, t_reading, t_cleanup, *completed_objs])
    db.flush()

    # Dependency: t_frontend depends on t_api; t_client_sync depends on t_api
    db.add(TaskDependency(task_id=t_frontend.id, depends_on_task_id=t_api.id))
    db.add(TaskDependency(task_id=t_client_sync.id, depends_on_task_id=t_api.id))
    db.flush()

    recompute_user_priorities(db, user.id)
    db.commit()

    # Generate initial optimized schedule for today
    generate_daily_schedule(
        db, user.id, schedule_date=today_str, include_breaks=True, reschedule_unfinished=False
    )
    evaluate_reminders(db, user.id, local_date=today_str)

    # Initial welcome assistant message
    db.add(
        ChatMessage(
            user_id=user.id,
            role="assistant",
            content=(
                "Welcome back, Alex. I've prioritized your active tasks and prepared an optimized schedule for today. "
                "Ask me what to focus on, add a task in plain English, or tell me how much free time you have."
            ),
            metadata_json=json.dumps({"ai_mode": "demo", "ai_provider": "demo-rule-engine"}),
        )
    )
    db.commit()
