import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.database import get_db
from app.models import Task, TaskDependency, User
from app.schemas import TaskCreate, TaskOut, TaskUpdate
from app.services.priority_engine import recompute_user_priorities
from app.services.reminder_engine import evaluate_reminders


router = APIRouter(prefix="/api/tasks", tags=["tasks"])


def _serialize_tasks(db: Session, tasks: list[Task]) -> list[TaskOut]:
    if not tasks:
        return []
    ids = [t.id for t in tasks]
    deps = (
        db.query(TaskDependency)
        .filter(
            (TaskDependency.task_id.in_(ids)) | (TaskDependency.depends_on_task_id.in_(ids))
        )
        .all()
    )
    all_user_tasks = {
        t.id: t.status
        for t in db.query(Task.id, Task.status)
        .filter(Task.user_id == tasks[0].user_id)
        .all()
    }

    dep_map: dict[str, list[str]] = {tid: [] for tid in ids}
    blocked_by_active: dict[str, int] = {tid: 0 for tid in ids}
    blocking_active: dict[str, int] = {tid: 0 for tid in ids}

    for d in deps:
        if d.task_id in dep_map:
            dep_map[d.task_id].append(d.depends_on_task_id)
            if all_user_tasks.get(d.depends_on_task_id) != "Completed":
                blocked_by_active[d.task_id] += 1
        if d.depends_on_task_id in blocking_active:
            if all_user_tasks.get(d.task_id) != "Completed":
                blocking_active[d.depends_on_task_id] += 1

    out: list[TaskOut] = []
    for t in tasks:
        try:
            tags = json.loads(t.tags_json or "[]")
        except Exception:
            tags = []
        out.append(
            TaskOut(
                id=t.id,
                title=t.title,
                description=t.description,
                due_at=t.due_at,
                importance=t.importance,
                estimated_minutes=t.estimated_minutes,
                category=t.category,
                tags=tags,
                status=t.status,
                priority_level=t.priority_level,
                priority_score=t.priority_score,
                priority_reason=t.priority_reason,
                dependency_ids=dep_map.get(t.id, []),
                blocked_by_count=blocked_by_active.get(t.id, 0),
                blocking_count=blocking_active.get(t.id, 0),
                completed_at=t.completed_at,
                created_at=t.created_at,
                updated_at=t.updated_at,
            )
        )
    return out


def _sync_dependencies(db: Session, user_id: str, task_id: str, dep_ids: list[str]) -> None:
    db.query(TaskDependency).filter(TaskDependency.task_id == task_id).delete()
    clean_ids = [did for did in dict.fromkeys(dep_ids) if did != task_id]
    if not clean_ids:
        return
    valid_targets = {
        t.id
        for t in db.query(Task.id)
        .filter(Task.user_id == user_id, Task.id.in_(clean_ids))
        .all()
    }
    for did in clean_ids:
        if did in valid_targets:
            db.add(TaskDependency(task_id=task_id, depends_on_task_id=did))


@router.get("", response_model=list[TaskOut])
def list_tasks(
    search: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    priority: str | None = Query(default=None),
    category: str | None = Query(default=None),
    tag: str | None = Query(default=None),
    sort_by: str = Query(default="priority_score"),
    sort_dir: str = Query(default="desc"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    # Ensure priority scores stay fresh relative to current clock
    recompute_user_priorities(db, current_user.id)
    db.commit()

    tasks = db.query(Task).filter(Task.user_id == current_user.id).all()
    filtered = tasks

    if search:
        q = search.lower().strip()
        filtered = [
            t
            for t in filtered
            if q in t.title.lower()
            or q in t.description.lower()
            or q in t.category.lower()
            or q in (t.tags_json or "").lower()
        ]
    if status_filter and status_filter != "All":
        filtered = [t for t in filtered if t.status == status_filter]
    if priority and priority != "All":
        filtered = [t for t in filtered if t.priority_level == priority]
    if category and category != "All":
        filtered = [t for t in filtered if t.category == category]
    if tag:
        tl = tag.lower().strip()
        filtered = [
            t
            for t in filtered
            if any(tl == item.lower() for item in json.loads(t.tags_json or "[]"))
        ]

    reverse = sort_dir.lower() != "asc"
    if sort_by == "due_at":
        filtered.sort(
            key=lambda t: (t.due_at is None, t.due_at.timestamp() if t.due_at else 0),
            reverse=reverse,
        )
    elif sort_by == "estimated_minutes":
        filtered.sort(key=lambda t: t.estimated_minutes, reverse=reverse)
    elif sort_by == "created_at":
        filtered.sort(key=lambda t: t.created_at.timestamp(), reverse=reverse)
    elif sort_by == "title":
        filtered.sort(key=lambda t: t.title.lower(), reverse=reverse)
    else:
        filtered.sort(
            key=lambda t: (
                1 if t.status == "Completed" else 0,
                -t.priority_score if reverse else t.priority_score,
            )
        )

    return _serialize_tasks(db, filtered)


@router.post("", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    now = datetime.now(timezone.utc)
    task = Task(
        user_id=current_user.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        due_at=payload.due_at,
        importance=payload.importance,
        estimated_minutes=payload.estimated_minutes,
        category=payload.category.strip(),
        tags_json=json.dumps([t.strip() for t in payload.tags if t.strip()]),
        status=payload.status,
        completed_at=now if payload.status == "Completed" else None,
    )
    db.add(task)
    db.flush()
    _sync_dependencies(db, current_user.id, task.id, payload.dependency_ids)
    db.flush()

    recompute_user_priorities(db, current_user.id)
    db.commit()
    db.refresh(task)
    evaluate_reminders(db, current_user.id)
    return _serialize_tasks(db, [task])[0]


@router.get("/{task_id}", response_model=TaskOut)
def get_task(
    task_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = (
        db.query(Task)
        .filter(Task.id == task_id, Task.user_id == current_user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    return _serialize_tasks(db, [task])[0]


@router.patch("/{task_id}", response_model=TaskOut)
def update_task(
    task_id: str,
    payload: TaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = (
        db.query(Task)
        .filter(Task.id == task_id, Task.user_id == current_user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    if payload.title is not None:
        task.title = payload.title.strip()
    if payload.description is not None:
        task.description = payload.description.strip()
    if payload.clear_due_at:
        task.due_at = None
    elif payload.due_at is not None:
        task.due_at = payload.due_at
    if payload.importance is not None:
        task.importance = payload.importance
    if payload.estimated_minutes is not None:
        task.estimated_minutes = payload.estimated_minutes
    if payload.category is not None:
        task.category = payload.category.strip()
    if payload.tags is not None:
        task.tags_json = json.dumps([t.strip() for t in payload.tags if t.strip()])
    if payload.status is not None:
        prev_status = task.status
        task.status = payload.status
        if payload.status == "Completed" and prev_status != "Completed":
            task.completed_at = datetime.now(timezone.utc)
        elif payload.status != "Completed":
            task.completed_at = None
    if payload.dependency_ids is not None:
        _sync_dependencies(db, current_user.id, task.id, payload.dependency_ids)

    db.flush()
    recompute_user_priorities(db, current_user.id)
    db.commit()
    db.refresh(task)
    evaluate_reminders(db, current_user.id)
    return _serialize_tasks(db, [task])[0]


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = (
        db.query(Task)
        .filter(Task.id == task_id, Task.user_id == current_user.id)
        .first()
    )
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    db.delete(task)
    db.flush()
    recompute_user_priorities(db, current_user.id)
    db.commit()
