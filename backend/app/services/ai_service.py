import json
import re
from datetime import datetime, timedelta, timezone

import httpx
from dateutil import parser as date_parser
from sqlalchemy.orm import Session

from app.config import settings
from app.models import ScheduleBlock, Task, TaskDependency, UserSettings
from app.services.priority_engine import recompute_user_priorities
from app.services.reminder_engine import create_schedule_change_notification, evaluate_reminders
from app.services.schedule_engine import generate_daily_schedule


WEEKDAYS = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}

WORD_NUMBERS = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "half": 0.5,
    "a": 1,
    "an": 1,
}


def _task_card(task: Task) -> dict:
    return {
        "id": task.id,
        "title": task.title,
        "status": task.status,
        "priority_level": task.priority_level,
        "priority_score": task.priority_score,
        "estimated_minutes": task.estimated_minutes,
        "category": task.category,
        "due_at": task.due_at.isoformat() if task.due_at else None,
        "priority_reason": task.priority_reason,
    }


def _infer_category(text: str, categories: list[str]) -> str:
    low = text.lower()
    mapping = [
        (["assignment", "homework", "exam", "study", "lecture", "essay", "paper", "lab", "python", "math"], "Academics"),
        (["deploy", "bug", "api", "refactor", "code", "pr", "review", "database", "test", "feature"], "Engineering"),
        (["meeting", "sync", "call", "standup", "interview", "1:1", "presentation"], "Meetings"),
        (["strategy", "architecture", "design", "spec", "plan", "write", "research"], "Deep Work"),
        (["groceries", "gym", "doctor", "errand", "clean", "pay", "personal"], "Personal"),
    ]
    for keywords, cat in mapping:
        if any(k in low for k in keywords) and cat in categories:
            return cat
    for cat in categories:
        if cat.lower() in low:
            return cat
    return categories[0] if categories else "General"


def _extract_duration_minutes(text: str) -> int | None:
    low = text.lower()
    match_num = re.search(r"(\d+(?:\.\d+)?)\s*(hours?|hrs?|hr|h|minutes?|mins?|min|m)\b", low)
    if match_num:
        val = float(match_num.group(1))
        unit = match_num.group(2)
        if unit.startswith("h"):
            return max(15, min(480, int(round(val * 60))))
        return max(10, min(480, int(round(val))))

    match_word = re.search(
        r"\b(one|two|three|four|five|six|half|an|a)\s+(free\s+)?(hours?|hrs?|hour|minutes?|mins?)\b",
        low,
    )
    if match_word:
        num = WORD_NUMBERS.get(match_word.group(1), 1)
        unit = match_word.group(3)
        if unit.startswith("h"):
            return max(15, min(480, int(round(num * 60))))
        return max(10, min(480, int(round(num))))
    return None


def _extract_due_datetime(text: str, now_local: datetime) -> datetime | None:
    low = text.lower()
    target_date = None

    if "today" in low or "tonight" in low:
        target_date = now_local.date()
    elif "tomorrow" in low:
        target_date = now_local.date() + timedelta(days=1)
    else:
        for name, wd in WEEKDAYS.items():
            if re.search(rf"\b(?:by|on|this|next)?\s*{name}\b", low):
                delta = (wd - now_local.weekday()) % 7
                if delta == 0:
                    delta = 7
                if f"next {name}" in low and delta < 7:
                    delta += 7
                target_date = now_local.date() + timedelta(days=delta)
                break

    if target_date is None:
        date_match = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", low)
        if date_match:
            try:
                target_date = date_parser.parse(date_match.group(1)).date()
            except Exception:
                target_date = None

    if target_date is None:
        return None

    hour, minute = 17, 0
    time_match = re.search(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b", low)
    if time_match:
        hour = int(time_match.group(1))
        minute = int(time_match.group(2) or 0)
        ampm = time_match.group(3)
        if ampm == "pm" and hour != 12:
            hour += 12
        elif ampm == "am" and hour == 12:
            hour = 0
    elif "morning" in low:
        hour, minute = 10, 0
    elif "tonight" in low or "evening" in low:
        hour, minute = 20, 0

    local_dt = datetime(
        target_date.year, target_date.month, target_date.day, hour, minute, tzinfo=now_local.tzinfo
    )
    return local_dt.astimezone(timezone.utc)


def _extract_task_title(text: str) -> str:
    cleaned = text.strip()
    patterns = [
        r"^(?:please\s+)?(?:add|create|schedule|remind me to|new)\s+(?:a\s+)?(?:high\s+priority\s+|urgent\s+|critical\s+)?task\s+(?:to\s+)?",
        r"^(?:please\s+)?(?:add|create)\s+(?:to\s+)?",
    ]
    for pat in patterns:
        cleaned = re.sub(pat, "", cleaned, flags=re.IGNORECASE).strip()

    # Strip trailing deadline/duration modifiers for clean title
    cleaned = re.sub(
        r"\s+(?:by|on|before|due)\s+(?:today|tomorrow|tonight|this\s+\w+|next\s+\w+|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d{4}-\d{2}-\d{2}).*$",
        "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip()
    cleaned = re.sub(
        r"\s+(?:for|taking|approx\.?)\s+\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|m)\b.*$",
        "",
        cleaned,
        flags=re.IGNORECASE,
    ).strip()
    cleaned = cleaned.strip(" .!?,")
    if not cleaned:
        return "Untitled Task"
    return cleaned[0].upper() + cleaned[1:]


def _execute_intent_and_reply(
    db: Session,
    user_id: str,
    user_message: str,
    local_date: str | None = None,
) -> tuple[str, dict]:
    now_local = datetime.now().astimezone()
    target_date = local_date or now_local.strftime("%Y-%m-%d")
    low = user_message.lower().strip()

    user_settings = db.get(UserSettings, user_id)
    categories = (
        json.loads(user_settings.categories_json)
        if user_settings and user_settings.categories_json
        else ["Deep Work", "Academics", "Engineering", "Meetings", "Personal"]
    )

    # 1. Create / Add Task intent
    if re.search(r"\b(add|create|new task|remind me to)\b", low) and not re.search(
        r"\b(reschedule|schedule|which|what|free|urgent)\b", low
    ):
        title = _extract_task_title(user_message)
        due_at = _extract_due_datetime(user_message, now_local)
        est_minutes = _extract_duration_minutes(user_message)
        if est_minutes is None:
            est_minutes = 90 if any(w in low for w in ["assignment", "project", "report", "essay"]) else 60
        importance = 5 if any(w in low for w in ["critical", "urgent", "exam", "final"]) else (
            4 if any(w in low for w in ["important", "high", "assignment", "deadline"]) else 3
        )
        category = _infer_category(user_message, categories)

        task = Task(
            user_id=user_id,
            title=title,
            description=f"Created via AI Assistant from prompt: \"{user_message.strip()}\"",
            due_at=due_at,
            importance=importance,
            estimated_minutes=est_minutes,
            category=category,
            tags_json=json.dumps(["assistant-added"]),
            status="Pending",
        )
        db.add(task)
        db.flush()
        recompute_user_priorities(db, user_id)
        db.commit()
        db.refresh(task)
        evaluate_reminders(db, user_id, local_date=target_date)

        due_str = (
            task.due_at.astimezone().strftime("%a, %b %d at %I:%M %p")
            if task.due_at
            else "no fixed deadline"
        )
        reply = (
            f"Added **{task.title}** under **{task.category}** ({task.estimated_minutes}m, {due_str}).\n\n"
            f"Assigned **{task.priority_level} Priority** (score {task.priority_score}/100): {task.priority_reason}"
        )
        return reply, {"action": "task_created", "tasks": [_task_card(task)]}

    # 2. Reschedule / Replan intent
    if re.search(r"\b(reschedule|replan|reorganize|optimize schedule|generate schedule)\b", low):
        blocks, summary = generate_daily_schedule(
            db, user_id, schedule_date=target_date, include_breaks=True, reschedule_unfinished=True
        )
        task_blocks = [b for b in blocks if b.block_type == "task"]
        msg_summary = (
            f"Re-optimized schedule for {target_date}: placed {summary['scheduled_task_blocks']} task block(s) "
            f"and rolled over {summary['rescheduled_from_past']} unfinished past block(s)."
        )
        create_schedule_change_notification(db, user_id, target_date, msg_summary)

        if not task_blocks:
            return (
                f"Your schedule for {target_date} has no pending tasks left to place. You have an open day.",
                {"action": "rescheduled", "summary": summary, "blocks": []},
            )

        lines = [
            f"I've regenerated your schedule for **{target_date}** ({summary['scheduled_task_blocks']} focus blocks, "
            f"{summary['rescheduled_from_past']} unfinished block(s) moved forward):"
        ]
        for b in blocks[:8]:
            tag = "Break" if b.block_type == "break" else "Task"
            lines.append(f"- `{b.start_time}–{b.end_time}` · **{b.title}** ({tag})")
        if summary["unscheduled_count"] > 0:
            lines.append(
                f"\nNote: {summary['unscheduled_count']} lower-priority task(s) did not fit within today's working hours."
            )
        return "\n".join(lines), {
            "action": "rescheduled",
            "summary": summary,
            "blocks": [
                {
                    "id": b.id,
                    "title": b.title,
                    "start_time": b.start_time,
                    "end_time": b.end_time,
                    "block_type": b.block_type,
                }
                for b in blocks
            ],
        }

    # Load current active tasks for analytical queries
    recompute_user_priorities(db, user_id)
    db.commit()
    active_tasks = (
        db.query(Task)
        .filter(Task.user_id == user_id, Task.status != "Completed")
        .order_by(Task.priority_score.desc())
        .all()
    )

    if not active_tasks:
        return (
            "You currently have no pending or in-progress tasks. Add a task anytime and I will prioritize and schedule it for you.",
            {"action": "info", "tasks": []},
        )

    # 3. Free-time window recommendation ("I have two free hours. What can I complete?")
    avail_mins = _extract_duration_minutes(user_message)
    if avail_mins is not None and re.search(r"\b(free|have|available|fit|complete|finish|window)\b", low):
        deps = db.query(TaskDependency).all()
        active_ids = {t.id for t in active_tasks}
        blocked_ids = {d.task_id for d in deps if d.task_id in active_ids and d.depends_on_task_id in active_ids}

        unblocked = [t for t in active_tasks if t.id not in blocked_ids]
        selected: list[Task] = []
        used = 0
        for t in unblocked:
            if t.estimated_minutes <= (avail_mins - used):
                selected.append(t)
                used += t.estimated_minutes

        if not selected:
            shortest = min(unblocked or active_tasks, key=lambda t: t.estimated_minutes)
            return (
                f"None of your unblocked tasks fit completely inside **{avail_mins} minutes** "
                f"(the shortest is **{shortest.title}** at {shortest.estimated_minutes}m). "
                f"I recommend starting **{active_tasks[0].title}** and completing the first {avail_mins}-minute focus block.",
                {"action": "free_time_plan", "tasks": [_task_card(active_tasks[0])]},
            )

        lines = [
            f"In **{avail_mins} free minutes**, you can realistically complete **{len(selected)} task(s)** "
            f"totaling **{used} minutes** (leaving {avail_mins - used}m buffer):"
        ]
        for t in selected:
            lines.append(f"- **{t.title}** · {t.estimated_minutes}m · {t.priority_level} Priority")
        return "\n".join(lines), {"action": "free_time_plan", "tasks": [_task_card(t) for t in selected]}

    # 4. Urgent / Priority tasks query
    if re.search(r"\b(urgent|critical|overdue|priority|most important|top tasks)\b", low):
        top = active_tasks[:4]
        lines = ["Here are your highest-urgency tasks right now:"]
        for idx, t in enumerate(top, 1):
            lines.append(f"{idx}. **{t.title}** ({t.priority_level} · {t.priority_score}/100) — {t.priority_reason}")
        return "\n".join(lines), {"action": "urgent_list", "tasks": [_task_card(t) for t in top]}

    # 5. Focus / Today / Daily overview query
    todays_blocks = (
        db.query(ScheduleBlock)
        .filter(
            ScheduleBlock.user_id == user_id,
            ScheduleBlock.schedule_date == target_date,
            ScheduleBlock.block_type == "task",
            ScheduleBlock.is_completed == False,  # noqa: E712
        )
        .order_by(ScheduleBlock.start_time.asc())
        .all()
    )
    top3 = active_tasks[:3]
    total_est = sum(t.estimated_minutes for t in active_tasks)
    lines = [
        f"You have **{len(active_tasks)} active tasks** ({round(total_est / 60, 1)}h estimated total). "
        f"Here is what deserves your focus today ({target_date}):"
    ]
    for idx, t in enumerate(top3, 1):
        lines.append(f"{idx}. **{t.title}** · {t.priority_level} ({t.estimated_minutes}m) — {t.priority_reason}")
    if todays_blocks:
        lines.append(
            f"\nYour next scheduled block on today's timeline is **{todays_blocks[0].title}** "
            f"(`{todays_blocks[0].start_time}–{todays_blocks[0].end_time}`)."
        )
    else:
        lines.append(
            "\nYou don't have task blocks generated for today yet — ask me to *\"Reschedule my unfinished tasks\"* or open **Today's Schedule** to generate a plan."
        )
    return "\n".join(lines), {"action": "focus_summary", "tasks": [_task_card(t) for t in top3]}


def _build_grounding_context(db: Session, user_id: str, local_date: str) -> str:
    tasks = (
        db.query(Task)
        .filter(Task.user_id == user_id)
        .order_by(Task.priority_score.desc())
        .all()
    )
    blocks = (
        db.query(ScheduleBlock)
        .filter(ScheduleBlock.user_id == user_id, ScheduleBlock.schedule_date == local_date)
        .order_by(ScheduleBlock.start_time.asc())
        .all()
    )
    task_summary = [
        {
            "title": t.title,
            "status": t.status,
            "priority": t.priority_level,
            "score": t.priority_score,
            "est_min": t.estimated_minutes,
            "category": t.category,
            "due_at": t.due_at.isoformat() if t.due_at else None,
            "reason": t.priority_reason,
        }
        for t in tasks[:20]
    ]
    sched_summary = [
        {
            "time": f"{b.start_time}-{b.end_time}",
            "title": b.title,
            "type": b.block_type,
            "done": b.is_completed,
        }
        for b in blocks
    ]
    return json.dumps({"date": local_date, "tasks": task_summary, "schedule": sched_summary})


async def _polish_with_live_llm(
    user_message: str, base_reply: str, context_json: str
) -> tuple[str, str, str] | None:
    """
    If an OpenAI or Gemini API key is configured, synthesizes a grounded natural-language
    reply using real application state. Returns (reply, ai_mode, ai_provider) or None on failure.
    """
    system_prompt = (
        "You are Cadence, a concise, practical personal productivity assistant. "
        "You MUST stay 100% grounded in the user's real task/schedule JSON and the deterministic action result below. "
        "Never invent tasks, deadlines, or durations not present in the context. Keep formatting crisp with markdown bullets."
    )
    prompt = (
        f"User request: {user_message}\n\n"
        f"Deterministic engine result (already executed on the database):\n{base_reply}\n\n"
        f"Live database snapshot:\n{context_json}\n\n"
        "Respond clearly and concisely to the user based strictly on these facts."
    )

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            if settings.ai_provider == "openai":
                resp = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {settings.openai_api_key}"},
                    json={
                        "model": settings.openai_model,
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": prompt},
                        ],
                        "temperature": 0.2,
                    },
                )
                resp.raise_for_status()
                text = resp.json()["choices"][0]["message"]["content"].strip()
                return text, "live", f"openai:{settings.openai_model}"

            if settings.ai_provider == "gemini":
                url = (
                    f"https://generativelanguage.googleapis.com/v1beta/models/"
                    f"{settings.gemini_model}:generateContent?key={settings.gemini_api_key}"
                )
                resp = await client.post(
                    url,
                    json={
                        "contents": [{"parts": [{"text": f"{system_prompt}\n\n{prompt}"}]}],
                        "generationConfig": {"temperature": 0.2},
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                text = data["candidates"][0]["content"]["parts"][0]["text"].strip()
                return text, "live", f"gemini:{settings.gemini_model}"
    except Exception:
        return None
    return None


async def handle_assistant_message(
    db: Session,
    user_id: str,
    user_message: str,
    local_date: str | None = None,
) -> tuple[str, dict]:
    target_date = local_date or datetime.now().astimezone().strftime("%Y-%m-%d")
    base_reply, metadata = _execute_intent_and_reply(db, user_id, user_message, target_date)

    ai_mode = "demo"
    ai_provider = "demo-rule-engine"

    if settings.ai_provider in ("openai", "gemini"):
        context_json = _build_grounding_context(db, user_id, target_date)
        live_res = await _polish_with_live_llm(user_message, base_reply, context_json)
        if live_res is not None:
            base_reply, ai_mode, ai_provider = live_res

    metadata["ai_mode"] = ai_mode
    metadata["ai_provider"] = ai_provider
    return base_reply, metadata
