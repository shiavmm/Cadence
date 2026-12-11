from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import ScheduleBlock, Task, User
from app.schemas import (
    ScheduleBlockCreate,
    ScheduleBlockOut,
    ScheduleBlockUpdate,
    ScheduleGenerateRequest,
)
from app.services.priority_engine import recompute_user_priorities
from app.services.reminder_engine import create_schedule_change_notification, evaluate_reminders
from app.services.schedule_engine import generate_daily_schedule


router = APIRouter(prefix="/api/schedule", tags=["schedule"])


def _duration_mins(start_time: str, end_time: str) -> int:
    sh, sm = map(int, start_time.split(":"))
    eh, em = map(int, end_time.split(":"))
    return max(0, (eh * 60 + em) - (sh * 60 + sm))


def _serialize_blocks(db: Session, blocks: list[ScheduleBlock]) -> list[ScheduleBlockOut]:
    task_ids = [b.task_id for b in blocks if b.task_id]
    task_map: dict[str, Task] = {}
    if task_ids:
        for t in db.query(Task).filter(Task.id.in_(task_ids)).all():
            task_map[t.id] = t

    res: list[ScheduleBlockOut] = []
    for b in blocks:
        linked = task_map.get(b.task_id) if b.task_id else None
        res.append(
            ScheduleBlockOut(
                id=b.id,
                task_id=b.task_id,
                schedule_date=b.schedule_date,
                title=b.title,
                block_type=b.block_type,
                start_time=b.start_time,
                end_time=b.end_time,
                duration_minutes=_duration_mins(b.start_time, b.end_time),
                is_locked=b.is_locked,
                is_completed=b.is_completed,
                notes=b.notes,
                category=linked.category if linked else None,
                priority_level=linked.priority_level if linked else None,
            )
        )
    return res


@router.get("", response_model=list[ScheduleBlockOut])
def get_schedule(
    schedule_date: str | None = Query(default=None),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(ScheduleBlock).filter(ScheduleBlock.user_id == current_user.id)
    if schedule_date:
        q = q.filter(ScheduleBlock.schedule_date == schedule_date)
    if start_date:
        q = q.filter(ScheduleBlock.schedule_date >= start_date)
    if end_date:
        q = q.filter(ScheduleBlock.schedule_date <= end_date)
    blocks = q.order_by(ScheduleBlock.schedule_date.asc(), ScheduleBlock.start_time.asc()).all()
    return _serialize_blocks(db, blocks)


@router.post("/generate")
def generate_schedule(
    payload: ScheduleGenerateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    blocks, summary = generate_daily_schedule(
        db=db,
        user_id=current_user.id,
        schedule_date=payload.schedule_date,
        include_breaks=payload.include_breaks,
        reschedule_unfinished=payload.reschedule_unfinished,
    )
    msg = (
        f"Generated {summary['scheduled_task_blocks']} focus block(s) for {payload.schedule_date}."
    )
    if summary["rescheduled_from_past"] > 0:
        msg += f" Rescheduled {summary['rescheduled_from_past']} unfinished block(s) from earlier dates."
    create_schedule_change_notification(db, current_user.id, payload.schedule_date, msg)
    evaluate_reminders(db, current_user.id, local_date=payload.schedule_date)
    return {
        "blocks": _serialize_blocks(db, blocks),
        "summary": summary,
    }


@router.post("/blocks", response_model=ScheduleBlockOut, status_code=status.HTTP_201_CREATED)
def create_block(
    payload: ScheduleBlockCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Prevent overlaps with existing blocks on the same date
    existing = (
        db.query(ScheduleBlock)
        .filter(
            ScheduleBlock.user_id == current_user.id,
            ScheduleBlock.schedule_date == payload.schedule_date,
        )
        .all()
    )
    for b in existing:
        if not (payload.end_time <= b.start_time or payload.start_time >= b.end_time):
            raise HTTPException(
                status_code=400,
                detail=f"Time slot overlaps with '{b.title}' ({b.start_time}–{b.end_time})",
            )

    block = ScheduleBlock(
        user_id=current_user.id,
        task_id=payload.task_id,
        schedule_date=payload.schedule_date,
        title=payload.title.strip(),
        block_type=payload.block_type,
        start_time=payload.start_time,
        end_time=payload.end_time,
        is_locked=payload.is_locked,
        notes=payload.notes.strip(),
    )
    db.add(block)
    db.commit()
    db.refresh(block)
    return _serialize_blocks(db, [block])[0]


@router.patch("/blocks/{block_id}", response_model=ScheduleBlockOut)
def update_block(
    block_id: str,
    payload: ScheduleBlockUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    block = (
        db.query(ScheduleBlock)
        .filter(ScheduleBlock.id == block_id, ScheduleBlock.user_id == current_user.id)
        .first()
    )
    if not block:
        raise HTTPException(status_code=404, detail="Schedule block not found")

    new_start = payload.start_time or block.start_time
    new_end = payload.end_time or block.end_time
    if new_end <= new_start:
        raise HTTPException(status_code=400, detail="End time must be after start time")

    if payload.start_time is not None or payload.end_time is not None:
        others = (
            db.query(ScheduleBlock)
            .filter(
                ScheduleBlock.user_id == current_user.id,
                ScheduleBlock.schedule_date == block.schedule_date,
                ScheduleBlock.id != block.id,
            )
            .all()
        )
        for o in others:
            if not (new_end <= o.start_time or new_start >= o.end_time):
                raise HTTPException(
                    status_code=400,
                    detail=f"Updated time overlaps with '{o.title}' ({o.start_time}–{o.end_time})",
                )
        block.start_time = new_start
        block.end_time = new_end
        block.is_locked = True  # Manual time adjustment pins the block

    if payload.title is not None:
        block.title = payload.title.strip()
    if payload.is_locked is not None:
        block.is_locked = payload.is_locked
    if payload.notes is not None:
        block.notes = payload.notes.strip()
    if payload.is_completed is not None:
        block.is_completed = payload.is_completed
        if payload.is_completed and block.task_id:
            linked = db.get(Task, block.task_id)
            if linked and linked.user_id == current_user.id and linked.status != "Completed":
                linked.status = "Completed"
                linked.completed_at = datetime.now(timezone.utc)
                recompute_user_priorities(db, current_user.id)

    db.commit()
    db.refresh(block)
    return _serialize_blocks(db, [block])[0]


@router.delete("/blocks/{block_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_block(
    block_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    block = (
        db.query(ScheduleBlock)
        .filter(ScheduleBlock.id == block_id, ScheduleBlock.user_id == current_user.id)
        .first()
    )
    if not block:
        raise HTTPException(status_code=404, detail="Schedule block not found")
    db.delete(block)
    db.commit()
