export type PriorityLevel = "Critical" | "High" | "Medium" | "Low";
export type TaskStatus = "Pending" | "In Progress" | "Completed";
export type BlockType = "task" | "break" | "custom";

export interface User {
  id: string;
  name: string;
  email: string;
  created_at: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  due_at: string | null;
  importance: number;
  estimated_minutes: number;
  category: string;
  tags: string[];
  status: TaskStatus;
  priority_level: PriorityLevel;
  priority_score: number;
  priority_reason: string;
  dependency_ids: string[];
  blocked_by_count: number;
  blocking_count: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskPayload {
  title: string;
  description: string;
  due_at: string | null;
  clear_due_at?: boolean;
  importance: number;
  estimated_minutes: number;
  category: string;
  tags: string[];
  status: TaskStatus;
  dependency_ids: string[];
}

export interface ScheduleBlock {
  id: string;
  task_id: string | null;
  schedule_date: string;
  title: string;
  block_type: BlockType;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  is_locked: boolean;
  is_completed: boolean;
  notes: string;
  category: string | null;
  priority_level: PriorityLevel | null;
}

export interface NotificationItem {
  id: string;
  task_id: string | null;
  kind: string;
  severity: "critical" | "warning" | "info";
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface UserSettings {
  work_start_time: string;
  work_end_time: string;
  daily_capacity_minutes: number;
  break_minutes: number;
  max_focus_minutes: number;
  reminders_enabled: boolean;
  deadline_lead_minutes: number;
  pre_task_reminder_minutes: number;
  overdue_alerts_enabled: boolean;
  schedule_change_alerts_enabled: boolean;
  categories: string[];
  ai_mode: "demo" | "live";
  ai_provider: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  metadata: {
    ai_mode?: "demo" | "live";
    ai_provider?: string;
    action?: string;
    tasks?: Array<{
      id: string;
      title: string;
      status: TaskStatus;
      priority_level: PriorityLevel;
      priority_score: number;
      estimated_minutes: number;
      category: string;
      due_at: string | null;
      priority_reason: string;
    }>;
    blocks?: Array<{
      id: string;
      title: string;
      start_time: string;
      end_time: string;
      block_type: BlockType;
    }>;
  };
  created_at: string;
}

export interface AnalyticsData {
  summary: {
    total_tasks: number;
    completed_count: number;
    pending_count: number;
    in_progress_count: number;
    overdue_count: number;
    completion_rate: number;
    total_completed_hours: number;
    total_pending_hours: number;
  };
  weekly_trend: Array<{
    date: string;
    label: string;
    completed: number;
    created: number;
    focus_hours: number;
  }>;
  category_breakdown: Array<{
    category: string;
    completed_minutes: number;
    planned_minutes: number;
    task_count: number;
    total_hours: number;
    completed_hours: number;
    planned_hours: number;
  }>;
  priority_distribution: Array<{
    priority: PriorityLevel;
    count: number;
  }>;
}
