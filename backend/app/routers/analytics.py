from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Task, User
from app.services.priority_engine import recompute_user_priorities


router = APIRouter(prefix="/api/analytics", tags=["analytics"])


def _aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


@router.get("")
def get_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    recompute_user_priorities(db, current_user.id)
    db.commit()

    now = datetime.now(timezone.utc)
    tasks = db.query(Task).filter(Task.user_id == current_user.id).all()

    total_tasks = len(tasks)
    completed_tasks = [t for t in tasks if t.status == "Completed"]
    pending_tasks = [t for t in tasks if t.status != "Completed"]
    in_progress_count = sum(1 for t in tasks if t.status == "In Progress")
    overdue_tasks = [
        t
        for t in pending_tasks
        if t.due_at is not None and (_aware(t.due_at) or now) < now
    ]

    completion_rate = round((len(completed_tasks) / total_tasks) * 100, 1) if total_tasks else 0.0

    # Weekly trend: last 7 local calendar days
    local_today = datetime.now().astimezone().date()
    day_buckets: dict[str, dict] = {}
    ordered_days: list[str] = []
    for offset in range(6, -1, -1):
        d = local_today - timedelta(days=offset)
        key = d.strftime("%Y-%m-%d")
        ordered_days.append(key)
        day_buckets[key] = {
            "date": key,
            "label": d.strftime("%a"),
            "completed": 0,
            "created": 0,
            "focus_hours": 0.0,
        }

    for t in completed_tasks:
        comp_dt = _aware(t.completed_at)
        if comp_dt:
            local_key = comp_dt.astimezone().strftime("%Y-%m-%d")
            if local_key in day_buckets:
                day_buckets[local_key]["completed"] += 1
                day_buckets[local_key]["focus_hours"] = round(
                    day_buckets[local_key]["focus_hours"] + (t.estimated_minutes / 60.0), 2
                )

    for t in tasks:
        cr_dt = _aware(t.created_at)
        if cr_dt:
            local_key = cr_dt.astimezone().strftime("%Y-%m-%d")
            if local_key in day_buckets:
                day_buckets[local_key]["created"] += 1

    # Category time breakdown (completed vs planned)
    cat_map: dict[str, dict] = {}
    for t in tasks:
        cat = t.category or "General"
        if cat not in cat_map:
            cat_map[cat] = {
                "category": cat,
                "completed_minutes": 0,
                "planned_minutes": 0,
                "task_count": 0,
            }
        cat_map[cat]["task_count"] += 1
        if t.status == "Completed":
            cat_map[cat]["completed_minutes"] += t.estimated_minutes
        else:
            cat_map[cat]["planned_minutes"] += t.estimated_minutes

    category_breakdown = sorted(
        [
            {
                **v,
                "total_hours": round((v["completed_minutes"] + v["planned_minutes"]) / 60.0, 2),
                "completed_hours": round(v["completed_minutes"] / 60.0, 2),
                "planned_hours": round(v["planned_minutes"] / 60.0, 2),
            }
            for v in cat_map.values()
        ],
        key=lambda x: x["total_hours"],
        reverse=True,
    )

    priority_counts = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    for t in pending_tasks:
        priority_counts[t.priority_level] = priority_counts.get(t.priority_level, 0) + 1

    total_completed_hours = round(
        sum(t.estimated_minutes for t in completed_tasks) / 60.0, 1
    )
    total_pending_hours = round(
        sum(t.estimated_minutes for t in pending_tasks) / 60.0, 1
    )

    return {
        "summary": {
            "total_tasks": total_tasks,
            "completed_count": len(completed_tasks),
            "pending_count": len(pending_tasks),
            "in_progress_count": in_progress_count,
            "overdue_count": len(overdue_tasks),
            "completion_rate": completion_rate,
            "total_completed_hours": total_completed_hours,
            "total_pending_hours": total_pending_hours,
        },
        "weekly_trend": [day_buckets[k] for k in ordered_days],
        "category_breakdown": category_breakdown,
        "priority_distribution": [
            {"priority": k, "count": v} for k, v in priority_counts.items()
        ],
    }
