from datetime import datetime, timezone
from sqlalchemy.orm import Session

from app.models import Notification, ScheduleBlock, Task, UserSettings


def _ensure_aware(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _upsert_notification(
    db: Session,
    user_id: str,
    task_id: str | None,
    kind: str,
    severity: str,
    title: str,
    message: str,
    dedupe_key: str,
) -> None:
    existing = (
        db.query(Notification)
        .filter(Notification.user_id == user_id, Notification.dedupe_key == dedupe_key)
        .first()
    )
    if existing:
        existing.severity = severity
        existing.title = title
        existing.message = message
        return
    db.add(
        Notification(
            user_id=user_id,
            task_id=task_id,
            kind=kind,
            severity=severity,
            title=title,
            message=message,
            dedupe_key=dedupe_key,
        )
    )


def create_schedule_change_notification(
    db: Session, user_id: str, schedule_date: str, summary_text: str
) -> None:
    settings = db.get(UserSettings, user_id)
    if settings and (not settings.reminders_enabled or not settings.schedule_change_alerts_enabled):
        return
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M")
    db.add(
        Notification(
            user_id=user_id,
            task_id=None,
            kind="schedule_change",
            severity="info",
            title=f"Schedule updated for {schedule_date}",
            message=summary_text,
            dedupe_key=f"sched:{schedule_date}:{stamp}",
        )
    )
    db.commit()


def evaluate_reminders(
    db: Session, user_id: str, local_date: str | None = None, now: datetime | None = None
) -> list[Notification]:
    """
    Synchronizes active smart reminders with real task deadlines, overdue states,
    immediate-attention items, and upcoming schedule blocks.
    """
    now = now or datetime.now(timezone.utc)
    settings = db.get(UserSettings, user_id)
    if settings and not settings.reminders_enabled:
        return (
            db.query(Notification)
            .filter(Notification.user_id == user_id)
            .order_by(Notification.created_at.desc())
            .limit(40)
            .all()
        )

    lead_minutes = settings.deadline_lead_minutes if settings else 1440
    pre_task_mins = settings.pre_task_reminder_minutes if settings else 15
    overdue_enabled = settings.overdue_alerts_enabled if settings else True

    active_tasks = (
        db.query(Task)
        .filter(Task.user_id == user_id, Task.status != "Completed")
        .all()
    )

    for task in active_tasks:
        due_at = _ensure_aware(task.due_at)
        if due_at is not None:
            mins_left = (due_at - now).total_seconds() / 60.0
            if mins_left < 0 and overdue_enabled:
                hrs_late = max(1, round(abs(mins_left) / 60.0))
                _upsert_notification(
                    db,
                    user_id=user_id,
                    task_id=task.id,
                    kind="overdue",
                    severity="critical",
                    title=f"Overdue: {task.title}",
                    message=f"Missed deadline by {hrs_late} hour(s). Reschedule or prioritize immediately.",
                    dedupe_key=f"overdue:{task.id}:{due_at.strftime('%Y%m%d')}",
                )
            elif 0 <= mins_left <= lead_minutes:
                if mins_left <= 120:
                    time_msg = f"due in {max(5, round(mins_left))} minutes"
                    sev = "critical"
                else:
                    hrs = round(mins_left / 60.0, 1)
                    time_msg = f"due in {hrs} hours"
                    sev = "warning"
                _upsert_notification(
                    db,
                    user_id=user_id,
                    task_id=task.id,
                    kind="deadline",
                    severity=sev,
                    title=f"Approaching deadline: {task.title}",
                    message=f"{task.title} is {time_msg} ({task.estimated_minutes}m estimated).",
                    dedupe_key=f"deadline:{task.id}:{due_at.strftime('%Y%m%d%H')}",
                )

        if task.priority_level == "Critical" and (due_at is None or due_at >= now):
            _upsert_notification(
                db,
                user_id=user_id,
                task_id=task.id,
                kind="immediate_attention",
                severity="warning",
                title=f"Immediate attention: {task.title}",
                message=task.priority_reason,
                dedupe_key=f"critical:{task.id}:{now.strftime('%Y%m%d')}",
            )

    target_date = local_date or now.astimezone().strftime("%Y-%m-%d")
    local_now = now.astimezone()
    current_mins = local_now.hour * 60 + local_now.minute
    todays_blocks = (
        db.query(ScheduleBlock)
        .filter(
            ScheduleBlock.user_id == user_id,
            ScheduleBlock.schedule_date == target_date,
            ScheduleBlock.block_type == "task",
            ScheduleBlock.is_completed == False,  # noqa: E712
        )
        .all()
    )
    for blk in todays_blocks:
        h, m = map(int, blk.start_time.split(":"))
        start_mins = h * 60 + m
        diff = start_mins - current_mins
        if 0 <= diff <= pre_task_mins:
            _upsert_notification(
                db,
                user_id=user_id,
                task_id=blk.task_id,
                kind="upcoming_block",
                severity="info",
                title=f"Starting soon ({blk.start_time}): {blk.title}",
                message=f"Scheduled block begins in {diff} minute(s) ({blk.start_time}–{blk.end_time}).",
                dedupe_key=f"upcoming:{blk.id}:{target_date}",
            )

    db.commit()
    return (
        db.query(Notification)
        .filter(Notification.user_id == user_id)
        .order_by(Notification.created_at.desc())
        .limit(40)
        .all()
    )
