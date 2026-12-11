from datetime import datetime
from sqlalchemy.orm import Session

from app.models import ScheduleBlock, Task, TaskDependency, UserSettings
from app.services.priority_engine import recompute_user_priorities


def _to_minutes(hhmm: str) -> int:
    h, m = map(int, hhmm.split(":"))
    return h * 60 + m


def _to_hhmm(minutes: int) -> str:
    h, m = divmod(minutes, 60)
    return f"{h:02d}:{m:02d}"


def _free_intervals(
    work_start: int, work_end: int, occupied: list[tuple[int, int]]
) -> list[tuple[int, int]]:
    if work_end <= work_start:
        return []
    merged: list[tuple[int, int]] = []
    for s, e in sorted(occupied):
        s_clamped = max(work_start, s)
        e_clamped = min(work_end, e)
        if e_clamped <= s_clamped:
            continue
        if not merged or s_clamped > merged[-1][1]:
            merged.append((s_clamped, e_clamped))
        else:
            merged[-1] = (merged[-1][0], max(merged[-1][1], e_clamped))

    free: list[tuple[int, int]] = []
    cursor = work_start
    for s, e in merged:
        if s > cursor:
            free.append((cursor, s))
        cursor = max(cursor, e)
    if cursor < work_end:
        free.append((cursor, work_end))
    return free


def generate_daily_schedule(
    db: Session,
    user_id: str,
    schedule_date: str,
    include_breaks: bool = True,
    reschedule_unfinished: bool = True,
) -> tuple[list[ScheduleBlock], dict]:
    """
    Generates a non-overlapping, dependency-aware daily schedule inside user working hours.
    Preserves locked blocks, inserts breaks between focus sessions, and optionally clears
    unfinished auto-scheduled blocks from earlier dates so they are re-planned today.
    """
    recompute_user_priorities(db, user_id)

    settings = db.get(UserSettings, user_id)
    work_start = _to_minutes(settings.work_start_time if settings else "09:00")
    work_end = _to_minutes(settings.work_end_time if settings else "18:00")
    break_mins = (settings.break_minutes if settings else 15) if include_breaks else 0
    max_focus = settings.max_focus_minutes if settings else 90

    rescheduled_count = 0
    if reschedule_unfinished:
        past_unfinished = (
            db.query(ScheduleBlock)
            .filter(
                ScheduleBlock.user_id == user_id,
                ScheduleBlock.schedule_date < schedule_date,
                ScheduleBlock.block_type == "task",
                ScheduleBlock.is_completed == False,  # noqa: E712
                ScheduleBlock.is_locked == False,  # noqa: E712
            )
            .all()
        )
        rescheduled_count = len(past_unfinished)
        for blk in past_unfinished:
            db.delete(blk)

    # Remove unlocked auto-generated blocks on target date; keep locked or completed blocks
    existing_target = (
        db.query(ScheduleBlock)
        .filter(
            ScheduleBlock.user_id == user_id,
            ScheduleBlock.schedule_date == schedule_date,
        )
        .all()
    )
    locked_blocks: list[ScheduleBlock] = []
    for blk in existing_target:
        if blk.is_locked or blk.is_completed:
            locked_blocks.append(blk)
        else:
            db.delete(blk)
    db.flush()

    occupied = [(_to_minutes(b.start_time), _to_minutes(b.end_time)) for b in locked_blocks]

    # Insert a natural midday break if no locked block covers 12:30-13:15 and working hours span lunch
    if include_breaks and work_start <= 11 * 60 and work_end >= 14 * 60:
        lunch_start, lunch_end = 12 * 60 + 30, 13 * 60 + 15
        overlaps_lunch = any(not (e <= lunch_start or s >= lunch_end) for s, e in occupied)
        if not overlaps_lunch:
            lunch_block = ScheduleBlock(
                user_id=user_id,
                task_id=None,
                schedule_date=schedule_date,
                title="Midday Recharge & Lunch Break",
                block_type="break",
                start_time=_to_hhmm(lunch_start),
                end_time=_to_hhmm(lunch_end),
                is_locked=False,
                is_completed=False,
                notes="Recommended recovery break between deep work blocks.",
            )
            db.add(lunch_block)
            occupied.append((lunch_start, lunch_end))

    free_slots = _free_intervals(work_start, work_end, occupied)

    # Active tasks not already locked/completed on this schedule_date
    already_scheduled_task_ids = {b.task_id for b in locked_blocks if b.task_id}
    active_tasks = (
        db.query(Task)
        .filter(Task.user_id == user_id, Task.status != "Completed")
        .all()
    )
    active_map = {t.id: t for t in active_tasks}

    deps = (
        db.query(TaskDependency)
        .filter(TaskDependency.task_id.in_(list(active_map.keys()) or ["__none__"]))
        .all()
    )
    unmet_prereqs: dict[str, set[str]] = {t.id: set() for t in active_tasks}
    for d in deps:
        if d.task_id in active_map and d.depends_on_task_id in active_map:
            unmet_prereqs[d.task_id].add(d.depends_on_task_id)

    # Priority-first topological ordering
    candidates = [t for t in active_tasks if t.id not in already_scheduled_task_ids]
    scheduled_ids: set[str] = set(already_scheduled_task_ids)
    ordered_tasks: list[Task] = []
    remaining = list(candidates)

    while remaining:
        ready = [t for t in remaining if not (unmet_prereqs[t.id] - scheduled_ids)]
        if not ready:
            # Break potential cycle gracefully by priority_score
            ready = remaining
        ready.sort(
            key=lambda t: (
                -t.priority_score,
                t.due_at.timestamp() if t.due_at else float("inf"),
                t.estimated_minutes,
            )
        )
        chosen = ready[0]
        ordered_tasks.append(chosen)
        scheduled_ids.add(chosen.id)
        remaining.remove(chosen)

    # Pack tasks into free intervals with intelligent focus chunking & breaks
    slot_idx = 0
    created_task_blocks = 0
    unscheduled_tasks: list[str] = []

    for task in ordered_tasks:
        minutes_needed = task.estimated_minutes
        placed_any = False

        while minutes_needed > 0 and slot_idx < len(free_slots):
            s, e = free_slots[slot_idx]
            avail = e - s
            if avail < 15:
                slot_idx += 1
                continue

            chunk = min(minutes_needed, max_focus, avail)
            if chunk < 15 and minutes_needed >= 15:
                slot_idx += 1
                continue

            block_end = s + chunk
            part_suffix = (
                ""
                if chunk == task.estimated_minutes
                else " (Focus Session)"
            )
            block = ScheduleBlock(
                user_id=user_id,
                task_id=task.id,
                schedule_date=schedule_date,
                title=f"{task.title}{part_suffix}",
                block_type="task",
                start_time=_to_hhmm(s),
                end_time=_to_hhmm(block_end),
                is_locked=False,
                is_completed=False,
                notes=task.priority_reason,
            )
            db.add(block)
            created_task_blocks += 1
            placed_any = True
            minutes_needed -= chunk

            next_start = block_end
            if break_mins > 0 and (e - next_start) >= break_mins + 15:
                brk_end = next_start + break_mins
                brk = ScheduleBlock(
                    user_id=user_id,
                    task_id=None,
                    schedule_date=schedule_date,
                    title="Short Break",
                    block_type="break",
                    start_time=_to_hhmm(next_start),
                    end_time=_to_hhmm(brk_end),
                    is_locked=False,
                    is_completed=False,
                    notes="Buffer to reset focus and avoid fatigue.",
                )
                db.add(brk)
                next_start = brk_end

            if next_start >= e - 5:
                slot_idx += 1
            else:
                free_slots[slot_idx] = (next_start, e)

        if not placed_any:
            unscheduled_tasks.append(task.title)

    db.commit()

    all_blocks = (
        db.query(ScheduleBlock)
        .filter(
            ScheduleBlock.user_id == user_id,
            ScheduleBlock.schedule_date == schedule_date,
        )
        .order_by(ScheduleBlock.start_time.asc())
        .all()
    )

    summary = {
        "schedule_date": schedule_date,
        "scheduled_task_blocks": created_task_blocks,
        "rescheduled_from_past": rescheduled_count,
        "unscheduled_count": len(unscheduled_tasks),
        "unscheduled_titles": unscheduled_tasks[:5],
    }
    return all_blocks, summary
