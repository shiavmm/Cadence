import json
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.config import settings as app_config
from app.database import get_db
from app.models import User, UserSettings
from app.schemas import SettingsOut, SettingsUpdate


router = APIRouter(prefix="/api/settings", tags=["settings"])


def _get_or_create(db: Session, user_id: str) -> UserSettings:
    s = db.get(UserSettings, user_id)
    if not s:
        s = UserSettings(user_id=user_id)
        db.add(s)
        db.commit()
        db.refresh(s)
    return s


def _serialize(s: UserSettings) -> SettingsOut:
    try:
        cats = json.loads(s.categories_json or "[]")
    except Exception:
        cats = ["Deep Work", "Academics", "Engineering", "Meetings", "Personal"]
    ai_mode = "demo" if app_config.ai_provider == "demo" else "live"
    ai_provider = (
        "demo-rule-engine"
        if app_config.ai_provider == "demo"
        else f"{app_config.ai_provider}:{app_config.openai_model if app_config.ai_provider == 'openai' else app_config.gemini_model}"
    )
    return SettingsOut(
        work_start_time=s.work_start_time,
        work_end_time=s.work_end_time,
        daily_capacity_minutes=s.daily_capacity_minutes,
        break_minutes=s.break_minutes,
        max_focus_minutes=s.max_focus_minutes,
        reminders_enabled=s.reminders_enabled,
        deadline_lead_minutes=s.deadline_lead_minutes,
        pre_task_reminder_minutes=s.pre_task_reminder_minutes,
        overdue_alerts_enabled=s.overdue_alerts_enabled,
        schedule_change_alerts_enabled=s.schedule_change_alerts_enabled,
        categories=cats,
        ai_mode=ai_mode,
        ai_provider=ai_provider,
    )


@router.get("", response_model=SettingsOut)
def get_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    s = _get_or_create(db, current_user.id)
    return _serialize(s)


@router.patch("", response_model=SettingsOut)
def update_settings(
    payload: SettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    s = _get_or_create(db, current_user.id)
    new_start = payload.work_start_time or s.work_start_time
    new_end = payload.work_end_time or s.work_end_time
    if new_end <= new_start:
        raise HTTPException(status_code=400, detail="Work end time must be after work start time")

    s.work_start_time = new_start
    s.work_end_time = new_end
    if payload.daily_capacity_minutes is not None:
        s.daily_capacity_minutes = payload.daily_capacity_minutes
    if payload.break_minutes is not None:
        s.break_minutes = payload.break_minutes
    if payload.max_focus_minutes is not None:
        s.max_focus_minutes = payload.max_focus_minutes
    if payload.reminders_enabled is not None:
        s.reminders_enabled = payload.reminders_enabled
    if payload.deadline_lead_minutes is not None:
        s.deadline_lead_minutes = payload.deadline_lead_minutes
    if payload.pre_task_reminder_minutes is not None:
        s.pre_task_reminder_minutes = payload.pre_task_reminder_minutes
    if payload.overdue_alerts_enabled is not None:
        s.overdue_alerts_enabled = payload.overdue_alerts_enabled
    if payload.schedule_change_alerts_enabled is not None:
        s.schedule_change_alerts_enabled = payload.schedule_change_alerts_enabled
    if payload.categories is not None:
        cleaned = [c.strip() for c in dict.fromkeys(payload.categories) if c.strip()]
        if not cleaned:
            raise HTTPException(status_code=400, detail="At least one category is required")
        s.categories_json = json.dumps(cleaned)

    db.commit()
    db.refresh(s)
    return _serialize(s)
