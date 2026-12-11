from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.models import Task, TaskDependency, UserSettings


def _ensure_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _format_duration(minutes: int) -> str:
    hrs, mins = divmod(minutes, 60)
    if hrs and mins:
        return f"{hrs}h {mins}m"
    if hrs:
        return f"{hrs} hour{'s' if hrs != 1 else ''}"
    return f"{mins} minutes"


def _format_deadline_phrase(hours_left: float) -> str:
    if hours_left < 0:
        overdue_h = abs(hours_left)
        if overdue_h < 24:
            return f"overdue by {max(1, round(overdue_h))} hour(s)"
        return f"overdue by {round(overdue_h / 24, 1)} day(s)"
    if hours_left < 3:
        return "due within the next 3 hours"
    if hours_left < 24:
        return "due today"
    if hours_left < 48:
        return "due tomorrow"
    days = round(hours_left / 24)
    return f"due in {days} day{'s' if days != 1 else ''}"


def recompute_user_priorities(db: Session, user_id: str, now: datetime | None = None) -> list[Task]:
    """
    Deterministic multi-factor prioritization across all user tasks.
    Evaluates:
      1. Deadline proximity
      2. Task importance (1-5)
      3. Estimated time required & slack pressure
      4. Computed urgency
      5. Dependency graph (blocking downstream tasks / blocked by upstream tasks)
      6. Current workload ratio against daily capacity
    """
    now = now or datetime.now(timezone.utc)
    tasks = db.query(Task).filter(Task.user_id == user_id).all()
    if not tasks:
        return []

    task_map = {t.id: t for t in tasks}
    deps = (
        db.query(TaskDependency)
        .filter(TaskDependency.task_id.in_(list(task_map.keys())))
        .all()
    )

    blocked_by_map: dict[str, list[str]] = {t.id: [] for t in tasks}
    blocking_map: dict[str, list[str]] = {t.id: [] for t in tasks}
    for d in deps:
        if d.task_id in task_map and d.depends_on_task_id in task_map:
            blocked_by_map[d.task_id].append(d.depends_on_task_id)
            blocking_map[d.depends_on_task_id].append(d.task_id)

    settings = db.get(UserSettings, user_id)
    daily_cap = settings.daily_capacity_minutes if settings else 360

    active_tasks = [t for t in tasks if t.status != "Completed"]
    total_pending_minutes = sum(t.estimated_minutes for t in active_tasks)
    workload_ratio = total_pending_minutes / max(daily_cap, 60)
    workload_bonus = min(8.0, max(0.0, (workload_ratio - 0.8) * 5.0))

    for task in tasks:
        if task.status == "Completed":
            task.priority_score = 0.0
            task.priority_level = "Low"
            task.priority_reason = "Task is completed; no further action required."
            continue

        due_at = _ensure_aware(task.due_at)

        # 1. Deadline proximity (0 - 40 pts) & 2. Urgency / slack pressure (0 - 15 pts)
        deadline_score = 8.0
        slack_score = 2.0
        deadline_phrase = "has no fixed deadline"

        if due_at is not None:
            hours_left = (due_at - now).total_seconds() / 3600.0
            est_hours = task.estimated_minutes / 60.0
            deadline_phrase = _format_deadline_phrase(hours_left)

            if hours_left <= 0:
                deadline_score = 40.0
                slack_score = 15.0
            elif hours_left <= 6:
                deadline_score = 37.0
                slack_score = 14.0
            elif hours_left <= 24:
                deadline_score = 33.0
                slack_score = min(14.0, 7.0 + (est_hours / max(hours_left, 1.0)) * 18.0)
            elif hours_left <= 48:
                deadline_score = 27.0
                slack_score = min(12.0, 5.0 + (est_hours / max(hours_left, 1.0)) * 18.0)
            elif hours_left <= 96:
                deadline_score = 20.0
                slack_score = min(9.0, 3.0 + (est_hours / max(hours_left, 1.0)) * 14.0)
            elif hours_left <= 168:
                deadline_score = 14.0
                slack_score = 4.0
            else:
                deadline_score = 8.0
                slack_score = 2.0

        # 3. Importance weight (1-5 -> 5 - 25 pts)
        importance_score = task.importance * 5.0

        # 4. Estimated effort weight (1 - 7 pts): larger commitments need earlier runway
        effort_score = min(7.0, 1.0 + (task.estimated_minutes / 60.0) * 1.5)

        # 5. Dependency impact (0 - 10 pts)
        active_downstream = [
            tid for tid in blocking_map[task.id] if task_map[tid].status != "Completed"
        ]
        active_upstream = [
            tid for tid in blocked_by_map[task.id] if task_map[tid].status != "Completed"
        ]
        dependency_score = min(10.0, len(active_downstream) * 5.0)
        blocked_penalty = 6.0 if active_upstream else 0.0

        # 6. Current workload pressure (0 - 8 pts when deadline is near)
        applied_workload_bonus = (
            workload_bonus if (due_at is not None and (due_at - now).total_seconds() <= 172800) else 0.0
        )

        # In-progress continuity small bump
        in_progress_bump = 3.0 if task.status == "In Progress" else 0.0

        raw_score = (
            deadline_score
            + slack_score
            + importance_score
            + effort_score
            + dependency_score
            + applied_workload_bonus
            + in_progress_bump
            - blocked_penalty
        )
        score = round(max(5.0, min(100.0, raw_score)), 1)

        if score >= 78.0 or (due_at is not None and due_at < now and task.importance >= 3):
            level = "Critical"
        elif score >= 58.0:
            level = "High"
        elif score >= 36.0:
            level = "Medium"
        else:
            level = "Low"

        duration_str = _format_duration(task.estimated_minutes)
        parts = [f"This task {deadline_phrase} and requires approximately {duration_str}"]
        if task.importance >= 4:
            parts.append("with high importance")
        if active_downstream:
            n_down = len(active_downstream)
            parts.append(f"and blocks {n_down} dependent task{'s' if n_down != 1 else ''}")
        reason_lead = " ".join(parts) + "."

        extras = []
        if active_upstream:
            extras.append(
                f"Waiting on {len(active_upstream)} prerequisite task{'s' if len(active_upstream) != 1 else ''}."
            )
        if applied_workload_bonus >= 3.0:
            extras.append("Current workload is heavy, elevating near-term urgency.")
        if task.status == "In Progress":
            extras.append("Already in progress.")

        reason_tail = f"It has been marked as {level} Priority."
        task.priority_score = score
        task.priority_level = level
        task.priority_reason = " ".join([reason_lead] + extras + [reason_tail])

    db.flush()
    return tasks
