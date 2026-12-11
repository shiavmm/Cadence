import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Circle,
  Clock,
  MessageSquare,
  Plus,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatDueLabel, formatDuration, getGreeting, toLocalDateKey } from "../lib/date";
import type { AnalyticsData, ScheduleBlock, Task } from "../types";
import type { OutletContextData } from "../components/layout/AppShell";
import { Card, CardHeader } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { ListSkeleton } from "../components/ui/Skeleton";
import { EmptyState } from "../components/ui/EmptyState";
import { PriorityBadge } from "../components/tasks/PriorityBadge";
import { useToast } from "../components/ui/Toast";

export function DashboardPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const { openQuickAdd, openTaskEdit, tasksVersion, bumpTasksVersion, refreshNotifications } =
    useOutletContext<OutletContextData>();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [blocks, setBlocks] = useState<ScheduleBlock[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const todayKey = toLocalDateKey();

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [tRes, sRes, aRes] = await Promise.all([
        api.get<Task[]>("/api/tasks"),
        api.get<ScheduleBlock[]>(`/api/schedule?schedule_date=${todayKey}`),
        api.get<AnalyticsData>("/api/analytics"),
      ]);
      setTasks(tRes);
      setBlocks(sRes);
      setAnalytics(aRes);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load dashboard", "error");
    } finally {
      setLoading(false);
    }
  }, [todayKey, toast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard, tasksVersion]);

  const toggleTaskComplete = async (task: Task) => {
    const nextStatus = task.status === "Completed" ? "Pending" : "Completed";
    await api.patch(`/api/tasks/${task.id}`, { status: nextStatus });
    toast(nextStatus === "Completed" ? `Completed "${task.title}"` : `Reopened "${task.title}"`);
    bumpTasksVersion();
    refreshNotifications();
  };

  const toggleBlockComplete = async (block: ScheduleBlock) => {
    await api.patch(`/api/schedule/blocks/${block.id}`, {
      is_completed: !block.is_completed,
    });
    toast(!block.is_completed ? `Checked off "${block.title}"` : "Block marked incomplete");
    bumpTasksVersion();
  };

  const handleGenerateSchedule = async () => {
    setGenerating(true);
    try {
      const res = await api.post<{ blocks: ScheduleBlock[]; summary: { scheduled_task_blocks: number } }>(
        "/api/schedule/generate",
        {
          schedule_date: todayKey,
          include_breaks: true,
          reschedule_unfinished: true,
        }
      );
      setBlocks(res.blocks);
      toast(`Optimized today's schedule (${res.summary.scheduled_task_blocks} focus blocks)`);
      refreshNotifications();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not generate schedule", "error");
    } finally {
      setGenerating(false);
    }
  };

  const activeTasks = tasks.filter((t) => t.status !== "Completed");
  const priorityTasks = activeTasks.slice(0, 5);
  const upcomingDeadlines = activeTasks
    .filter((t) => t.due_at !== null)
    .sort((a, b) => new Date(a.due_at!).getTime() - new Date(b.due_at!).getTime())
    .slice(0, 5);

  const taskBlocksToday = blocks.filter((b) => b.block_type === "task");
  const completedTodayBlocks = taskBlocksToday.filter((b) => b.is_completed).length;
  const totalBlocksToday = taskBlocksToday.length;
  const dailyProgressPct =
    totalBlocksToday > 0 ? Math.round((completedTodayBlocks / totalBlocksToday) * 100) : 0;

  const overdueTasks = activeTasks.filter(
    (t) => t.due_at && new Date(t.due_at).getTime() < Date.now()
  );

  // Build grounded daily recommendation items
  const recommendations: string[] = [];
  if (overdueTasks.length > 0) {
    recommendations.push(
      `Clear ${overdueTasks.length} overdue item${overdueTasks.length > 1 ? "s" : ""} first — "${overdueTasks[0].title}" requires ${formatDuration(overdueTasks[0].estimated_minutes)}.`
    );
  }
  if (priorityTasks.length > 0) {
    recommendations.push(
      `Protect uninterrupted focus time for "${priorityTasks[0].title}" (${priorityTasks[0].priority_level}, ${formatDuration(priorityTasks[0].estimated_minutes)}).`
    );
  }
  if (taskBlocksToday.length === 0 && activeTasks.length > 0) {
    recommendations.push(
      `You have ${activeTasks.length} pending tasks without a plan for today. Generate an optimized schedule to allocate time blocks.`
    );
  } else if (taskBlocksToday.length > 0) {
    const nextOpen = taskBlocksToday.find((b) => !b.is_completed);
    if (nextOpen) {
      recommendations.push(
        `Next up on your timeline: "${nextOpen.title}" from ${nextOpen.start_time} to ${nextOpen.end_time}.`
      );
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Personalized Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">
            {getGreeting(user?.name || "there")}
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-ink-muted">
            <span>
              {new Date().toLocaleDateString([], {
                weekday: "long",
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </span>
            <span>·</span>
            <div className="flex items-center gap-2">
              <span className="font-medium text-ink-secondary tabular-nums">
                Today&apos;s plan: {completedTodayBlocks}/{totalBlocksToday} blocks ({dailyProgressPct}%)
              </span>
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-border">
                <div
                  className="h-full bg-accent transition-all"
                  style={{ width: `${dailyProgressPct}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={handleGenerateSchedule} loading={generating}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Optimize Today</span>
          </Button>
          <Button variant="primary" onClick={() => openQuickAdd()}>
            <Plus className="h-3.5 w-3.5" />
            <span>Quick Add Task</span>
          </Button>
        </div>
      </div>

      {/* Compact Productivity Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Pending Tasks
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-xl font-semibold text-ink tabular-nums">
              {analytics?.summary.pending_count ?? activeTasks.length}
            </span>
            <span className="text-xs text-ink-muted tabular-nums">
              {analytics?.summary.total_pending_hours ?? 0}h est.
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Overdue
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span
              className={`text-xl font-semibold tabular-nums ${
                overdueTasks.length > 0 ? "text-red-700" : "text-ink"
              }`}
            >
              {overdueTasks.length}
            </span>
            <span className="text-xs text-ink-muted">
              {overdueTasks.length > 0 ? "Needs attention" : "All on track"}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Completed Total
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-xl font-semibold text-ink tabular-nums">
              {analytics?.summary.completed_count ?? 0}
            </span>
            <span className="text-xs text-ink-muted tabular-nums">
              {analytics?.summary.total_completed_hours ?? 0}h logged
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Completion Rate
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="text-xl font-semibold text-ink tabular-nums">
              {analytics?.summary.completion_rate ?? 0}%
            </span>
            <Link to="/analytics" className="text-xs font-medium text-accent hover:underline">
              View trends
            </Link>
          </div>
        </div>
      </div>

      {/* Main Two-Column Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 7 columns: Today's Schedule + Priority Tasks */}
        <div className="space-y-6 lg:col-span-7">
          <Card>
            <CardHeader
              title="Today's Schedule"
              subtitle="Time-blocked around your priorities, breaks, and working hours"
              action={
                <Link
                  to="/schedule"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  <span>Full timeline</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              }
            />
            {loading ? (
              <ListSkeleton rows={4} />
            ) : blocks.length === 0 ? (
              <EmptyState
                icon={<Clock className="h-5 w-5" />}
                title="No blocks scheduled for today"
                description="Let Cadence arrange your pending tasks into realistic time blocks with breaks."
                action={
                  <Button variant="primary" size="sm" onClick={handleGenerateSchedule}>
                    Generate Today&apos;s Schedule
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border">
                {blocks.slice(0, 7).map((blk) => (
                  <div
                    key={blk.id}
                    className={`flex items-center justify-between gap-3 px-4 py-2.5 ${
                      blk.block_type === "break" ? "bg-canvas/70" : "hover:bg-canvas/50"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-24 shrink-0 text-xs font-medium text-ink-muted tabular-nums">
                        {blk.start_time}–{blk.end_time}
                      </span>
                      {blk.block_type !== "break" ? (
                        <button
                          type="button"
                          onClick={() => toggleBlockComplete(blk)}
                          className="shrink-0 text-ink-muted hover:text-accent"
                        >
                          {blk.is_completed ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                          ) : (
                            <Circle className="h-4 w-4" />
                          )}
                        </button>
                      ) : (
                        <span className="h-4 w-4 shrink-0 rounded-full border border-dashed border-border-strong" />
                      )}
                      <div className="min-w-0">
                        <div
                          className={`truncate text-[13px] font-medium ${
                            blk.is_completed
                              ? "text-ink-muted line-through"
                              : blk.block_type === "break"
                                ? "text-ink-secondary"
                                : "text-ink"
                          }`}
                        >
                          {blk.title}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {blk.priority_level && <PriorityBadge level={blk.priority_level} />}
                      <span className="text-[11px] text-ink-muted tabular-nums">
                        {formatDuration(blk.duration_minutes)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Priority Queue"
              subtitle="Automatically ranked by deadline proximity, importance, duration, and dependencies"
              action={
                <Link
                  to="/tasks"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  <span>All tasks</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              }
            />
            {loading ? (
              <ListSkeleton rows={4} />
            ) : priorityTasks.length === 0 ? (
              <EmptyState
                title="All caught up"
                description="You have no active tasks. Create a new task to get started."
                action={
                  <Button variant="primary" size="sm" onClick={() => openQuickAdd()}>
                    Add Task
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border">
                {priorityTasks.map((task) => {
                  const due = formatDueLabel(task.due_at);
                  return (
                    <div
                      key={task.id}
                      className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-canvas/50"
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => toggleTaskComplete(task)}
                          className="mt-0.5 shrink-0 text-ink-muted hover:text-accent"
                          title="Mark complete"
                        >
                          <Circle className="h-4 w-4" />
                        </button>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => openTaskEdit(task)}
                            className="text-left text-[13px] font-medium text-ink hover:text-accent"
                          >
                            {task.title}
                          </button>
                          <p className="mt-0.5 text-xs leading-4 text-ink-muted">
                            {task.priority_reason}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                            <span className="rounded bg-canvas px-1.5 py-0.5 font-medium text-ink-secondary">
                              {task.category}
                            </span>
                            <span className="tabular-nums">
                              {formatDuration(task.estimated_minutes)}
                            </span>
                            <span
                              className={
                                due.isOverdue
                                  ? "font-medium text-red-700"
                                  : due.isSoon
                                    ? "font-medium text-amber-700"
                                    : ""
                              }
                            >
                              {due.text}
                            </span>
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0">
                        <PriorityBadge level={task.priority_level} score={task.priority_score} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        {/* Right 5 columns: AI Recommendations + Upcoming Deadlines + Pending Snapshot */}
        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader
              title="AI Daily Recommendations"
              subtitle="Grounded in your current tasks and schedule"
              action={
                <Link
                  to="/assistant"
                  className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                >
                  <MessageSquare className="h-3 w-3" />
                  <span>Ask Assistant</span>
                </Link>
              }
            />
            <div className="space-y-2.5 p-4">
              {recommendations.length === 0 ? (
                <p className="text-xs text-ink-muted">
                  Add tasks to receive tailored daily focus recommendations.
                </p>
              ) : (
                recommendations.map((rec, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2.5 rounded-md border border-border bg-canvas/70 px-3 py-2.5 text-xs leading-5 text-ink-secondary"
                  >
                    <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
                    <span>{rec}</span>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Upcoming Deadlines"
              subtitle="Chronological view of near-term commitments"
            />
            {loading ? (
              <ListSkeleton rows={3} />
            ) : upcomingDeadlines.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-ink-muted">
                No tasks with deadlines currently pending.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {upcomingDeadlines.map((t) => {
                  const due = formatDueLabel(t.due_at);
                  return (
                    <div
                      key={t.id}
                      onClick={() => openTaskEdit(t)}
                      className="flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5 hover:bg-canvas/50"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-ink">
                          {t.title}
                        </div>
                        <div
                          className={`mt-0.5 flex items-center gap-1 text-[11px] ${
                            due.isOverdue
                              ? "font-medium text-red-700"
                              : due.isSoon
                                ? "font-medium text-amber-700"
                                : "text-ink-muted"
                          }`}
                        >
                          {due.isOverdue && <AlertTriangle className="h-3 w-3" />}
                          <span>{due.text}</span>
                        </div>
                      </div>
                      <PriorityBadge level={t.priority_level} />
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Pending Tasks Snapshot"
              subtitle={`${activeTasks.length} active across all projects`}
            />
            <div className="divide-y divide-border">
              {activeTasks.slice(0, 4).map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleTaskComplete(t)}
                      className="text-ink-muted hover:text-accent"
                    >
                      <Circle className="h-3.5 w-3.5" />
                    </button>
                    <span className="truncate text-xs font-medium text-ink">
                      {t.title}
                    </span>
                  </div>
                  <span className="shrink-0 text-[11px] text-ink-muted tabular-nums">
                    {formatDuration(t.estimated_minutes)}
                  </span>
                </div>
              ))}
              {activeTasks.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-ink-muted">
                  No pending tasks.
                </div>
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
