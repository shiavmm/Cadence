from datetime import datetime
from typing import Literal

from pydantic import BaseModel, EmailStr, Field, field_validator


PriorityLevel = Literal["Critical", "High", "Medium", "Low"]
TaskStatus = Literal["Pending", "In Progress", "Completed"]
BlockType = Literal["task", "break", "custom"]


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class UserOut(BaseModel):
    id: str
    name: str
    email: str
    created_at: datetime


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    description: str = Field(default="", max_length=4000)
    due_at: datetime | None = None
    importance: int = Field(default=3, ge=1, le=5)
    estimated_minutes: int = Field(default=60, ge=5, le=720)
    category: str = Field(default="General", min_length=1, max_length=80)
    tags: list[str] = Field(default_factory=list)
    status: TaskStatus = "Pending"
    dependency_ids: list[str] = Field(default_factory=list)


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    description: str | None = Field(default=None, max_length=4000)
    due_at: datetime | None = None
    clear_due_at: bool = False
    importance: int | None = Field(default=None, ge=1, le=5)
    estimated_minutes: int | None = Field(default=None, ge=5, le=720)
    category: str | None = Field(default=None, min_length=1, max_length=80)
    tags: list[str] | None = None
    status: TaskStatus | None = None
    dependency_ids: list[str] | None = None


class TaskOut(BaseModel):
    id: str
    title: str
    description: str
    due_at: datetime | None
    importance: int
    estimated_minutes: int
    category: str
    tags: list[str]
    status: TaskStatus
    priority_level: PriorityLevel
    priority_score: float
    priority_reason: str
    dependency_ids: list[str]
    blocked_by_count: int
    blocking_count: int
    completed_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ScheduleBlockOut(BaseModel):
    id: str
    task_id: str | None
    schedule_date: str
    title: str
    block_type: BlockType
    start_time: str
    end_time: str
    duration_minutes: int
    is_locked: bool
    is_completed: bool
    notes: str
    category: str | None = None
    priority_level: PriorityLevel | None = None


class ScheduleGenerateRequest(BaseModel):
    schedule_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    include_breaks: bool = True
    reschedule_unfinished: bool = True


class ScheduleBlockCreate(BaseModel):
    schedule_date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$")
    task_id: str | None = None
    title: str = Field(min_length=1, max_length=240)
    block_type: BlockType = "custom"
    start_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    end_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    is_locked: bool = True
    notes: str = Field(default="", max_length=1000)

    @field_validator("end_time")
    @classmethod
    def check_time_order(cls, v: str, info):
        start = info.data.get("start_time")
        if start and v <= start:
            raise ValueError("end_time must be after start_time")
        return v


class ScheduleBlockUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    start_time: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    end_time: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    is_locked: bool | None = None
    is_completed: bool | None = None
    notes: str | None = Field(default=None, max_length=1000)


class NotificationOut(BaseModel):
    id: str
    task_id: str | None
    kind: str
    severity: str
    title: str
    message: str
    is_read: bool
    created_at: datetime


class SettingsOut(BaseModel):
    work_start_time: str
    work_end_time: str
    daily_capacity_minutes: int
    break_minutes: int
    max_focus_minutes: int
    reminders_enabled: bool
    deadline_lead_minutes: int
    pre_task_reminder_minutes: int
    overdue_alerts_enabled: bool
    schedule_change_alerts_enabled: bool
    categories: list[str]
    ai_mode: str
    ai_provider: str


class SettingsUpdate(BaseModel):
    work_start_time: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    work_end_time: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    daily_capacity_minutes: int | None = Field(default=None, ge=60, le=960)
    break_minutes: int | None = Field(default=None, ge=0, le=60)
    max_focus_minutes: int | None = Field(default=None, ge=25, le=240)
    reminders_enabled: bool | None = None
    deadline_lead_minutes: int | None = Field(default=None, ge=15, le=10080)
    pre_task_reminder_minutes: int | None = Field(default=None, ge=5, le=180)
    overdue_alerts_enabled: bool | None = None
    schedule_change_alerts_enabled: bool | None = None
    categories: list[str] | None = None


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    local_date: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class ChatMessageOut(BaseModel):
    id: str
    role: Literal["user", "assistant"]
    content: str
    metadata: dict
    created_at: datetime
