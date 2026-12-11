import { useCallback, useEffect, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Coffee,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { api } from "../lib/api";
import { formatDuration, toLocalDateKey } from "../lib/date";
import type { BlockType, ScheduleBlock, Task, UserSettings } from "../types";
import type { OutletContextData } from "../components/layout/AppShell";
import { Card, CardHeader } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { ListSkeleton } from "../components/ui/Skeleton";
import { EmptyState } from "../components/ui/EmptyState";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { PriorityBadge } from "../components/tasks/PriorityBadge";
import { BlockEditModal } from "../components/schedule/BlockEditModal";
import { useToast } from "../components/ui/Toast";

function addDays(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return toLocalDateKey(dt);
}

export function SchedulePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialDate = searchParams.get("date") || toLocalDateKey();

  const { toast } = useToast();
  const { bumpTasksVersion, refreshNotifications, tasksVersion } =
    useOutletContext<OutletContextData>();

  const [scheduleDate, setScheduleDate] = useState(initialDate);
  const [blocks, setBlocks] = useState<ScheduleBlock[]>([]);
  const [pendingTasks, setPendingTasks] = useState<Task[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [includeBreaks, setIncludeBreaks] = useState(true);
  const [rescheduleUnfinished, setRescheduleUnfinished] = useState(true);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<ScheduleBlock | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScheduleBlock | null>(null);

  useEffect(() => {
    const paramDate = searchParams.get("date");
    if (paramDate && paramDate !== scheduleDate) {
      setScheduleDate(paramDate);
    }
  }, [searchParams, scheduleDate]);

  const changeDate = (next: string) => {
    setScheduleDate(next);
    setSearchParams({ date: next });
  };

  const loadSchedule = useCallback(async () => {
    setLoading(true);
    try {
      const [bRes, tRes, sRes] = await Promise.all([
        api.get<ScheduleBlock[]>(`/api/schedule?schedule_date=${scheduleDate}`),
        api.get<Task[]>("/api/tasks?status=Pending"),
        api.get<UserSettings>("/api/settings"),
      ]);
      setBlocks(bRes);
      setPendingTasks(tRes);
      setSettings(sRes);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load schedule", "error");
    } finally {
      setLoading(false);
    }
  }, [scheduleDate, toast]);

  useEffect(() => {
    loadSchedule();
  }, [loadSchedule, tasksVersion]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await api.post<{
        blocks: ScheduleBlock[];
        summary: {
          scheduled_task_blocks: number;
          rescheduled_from_past: number;
          unscheduled_count: number;
        };
      }>("/api/schedule/generate", {
        schedule_date: scheduleDate,
        include_breaks: includeBreaks,
        reschedule_unfinished: rescheduleUnfinished,
      });
      setBlocks(res.blocks);
      toast(
        `Generated ${res.summary.scheduled_task_blocks} focus blocks` +
          (res.summary.rescheduled_from_past > 0
            ? ` (${res.summary.rescheduled_from_past} rolled over)`
            : "")
      );
      refreshNotifications();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to generate schedule", "error");
    } finally {
      setGenerating(false);
    }
  };

  const toggleBlockDone = async (blk: ScheduleBlock) => {
    const updated = await api.patch<ScheduleBlock>(`/api/schedule/blocks/${blk.id}`, {
      is_completed: !blk.is_completed,
    });
    setBlocks((prev) => prev.map((b) => (b.id === blk.id ? updated : b)));
    toast(updated.is_completed ? `Completed "${blk.title}"` : "Marked block incomplete");
    bumpTasksVersion();
    refreshNotifications();
  };

  const toggleLock = async (blk: ScheduleBlock) => {
    const updated = await api.patch<ScheduleBlock>(`/api/schedule/blocks/${blk.id}`, {
      is_locked: !blk.is_locked,
    });
    setBlocks((prev) => prev.map((b) => (b.id === blk.id ? updated : b)));
    toast(updated.is_locked ? "Block pinned" : "Block unlocked", "info");
  };

  const saveBlockModal = async (data: {
    id?: string;
    title: string;
    block_type: BlockType;
    start_time: string;
    end_time: string;
    is_locked: boolean;
    notes: string;
  }) => {
    if (data.id) {
      await api.patch(`/api/schedule/blocks/${data.id}`, {
        title: data.title,
        start_time: data.start_time,
        end_time: data.end_time,
        is_locked: data.is_locked,
        notes: data.notes,
      });
      toast("Schedule block updated");
    } else {
      await api.post("/api/schedule/blocks", {
        schedule_date: scheduleDate,
        title: data.title,
        block_type: data.block_type,
        start_time: data.start_time,
        end_time: data.end_time,
        is_locked: data.is_locked,
        notes: data.notes,
      });
      toast("Time block added");
    }
    loadSchedule();
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    await api.delete(`/api/schedule/blocks/${deleteTarget.id}`);
    setBlocks((prev) => prev.filter((b) => b.id !== deleteTarget.id));
    setDeleteTarget(null);
    toast("Removed block from schedule");
  };

  const quickScheduleTask = async (task: Task) => {
    // Find first free 15-min aligned slot after the last block or at work_start_time
    const startDefault = settings?.work_start_time || "09:00";
    let startMins =
      Number(startDefault.split(":")[0]) * 60 + Number(startDefault.split(":")[1]);
    if (blocks.length > 0) {
      const lastEnd = blocks[blocks.length - 1].end_time;
      startMins = Number(lastEnd.split(":")[0]) * 60 + Number(lastEnd.split(":")[1]);
    }
    const endMins = Math.min(23 * 60 + 45, startMins + Math.min(task.estimated_minutes, 90));
    const fmt = (m: number) =>
      `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

    try {
      await api.post("/api/schedule/blocks", {
        schedule_date: scheduleDate,
        task_id: task.id,
        title: task.title,
        block_type: "task",
        start_time: fmt(startMins),
        end_time: fmt(endMins),
        is_locked: true,
        notes: task.priority_reason,
      });
      toast(`Placed "${task.title}" at ${fmt(startMins)}`);
      loadSchedule();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not place task", "error");
    }
  };

  const scheduledTaskIds = new Set(blocks.map((b) => b.task_id).filter(Boolean));
  const unscheduledTasks = pendingTasks.filter((t) => !scheduledTaskIds.has(t.id));
  const totalFocusMins = blocks
    .filter((b) => b.block_type === "task")
    .reduce((acc, b) => acc + b.duration_minutes, 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">
            Daily Schedule
          </h1>
          <p className="mt-0.5 text-xs text-ink-muted">
            Working hours: {settings?.work_start_time || "09:00"}–
            {settings?.work_end_time || "18:00"} · {formatDuration(totalFocusMins)} scheduled
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-border bg-surface">
            <button
              type="button"
              onClick={() => changeDate(addDays(scheduleDate, -1))}
              className="p-2 text-ink-secondary hover:bg-canvas hover:text-ink"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <input
              type="date"
              value={scheduleDate}
              onChange={(e) => e.target.value && changeDate(e.target.value)}
              className="bg-transparent px-2 text-xs font-medium text-ink focus:outline-none"
            />
            <button
              type="button"
              onClick={() => changeDate(addDays(scheduleDate, 1))}
              className="p-2 text-ink-secondary hover:bg-canvas hover:text-ink"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => changeDate(toLocalDateKey())}
          >
            Today
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setEditingBlock(null);
              setEditModalOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Block</span>
          </Button>
          <Button variant="primary" size="sm" onClick={handleGenerate} loading={generating}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Generate Optimized Schedule</span>
          </Button>
        </div>
      </div>

      {/* Generator Options */}
      <div className="flex flex-wrap items-center gap-5 rounded-lg border border-border bg-surface px-4 py-2.5 text-xs text-ink-secondary">
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={includeBreaks}
            onChange={(e) => setIncludeBreaks(e.target.checked)}
            className="rounded border-border-strong text-accent focus:ring-accent"
          />
          <span>Insert recovery breaks ({settings?.break_minutes ?? 15}m) & midday lunch</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={rescheduleUnfinished}
            onChange={(e) => setRescheduleUnfinished(e.target.checked)}
            className="rounded border-border-strong text-accent focus:ring-accent"
          />
          <span>Roll over unfinished tasks from previous days</span>
        </label>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Timeline */}
        <div className="lg:col-span-8">
          <Card>
            <CardHeader
              title={`Timeline · ${scheduleDate}`}
              subtitle="Click pencil to adjust times manually, or pin blocks to lock them"
            />
            {loading ? (
              <ListSkeleton rows={6} />
            ) : blocks.length === 0 ? (
              <EmptyState
                icon={<Clock className="h-5 w-5" />}
                title="No schedule generated for this date"
                description="Click 'Generate Optimized Schedule' to build a conflict-free plan from your pending tasks."
                action={
                  <Button variant="primary" size="sm" onClick={handleGenerate}>
                    Generate Schedule
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border">
                {blocks.map((blk) => {
                  const isBreak = blk.block_type === "break";
                  return (
                    <div
                      key={blk.id}
                      className={`flex items-start justify-between gap-3 px-4 py-3 ${
                        isBreak ? "bg-canvas/75" : "hover:bg-canvas/40"
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-3.5">
                        <div className="w-24 shrink-0 pt-0.5">
                          <div className="text-xs font-semibold text-ink tabular-nums">
                            {blk.start_time}
                          </div>
                          <div className="text-[11px] text-ink-muted tabular-nums">
                            to {blk.end_time} · {formatDuration(blk.duration_minutes)}
                          </div>
                        </div>

                        <div className="pt-0.5">
                          {isBreak ? (
                            <Coffee className="h-4 w-4 text-ink-muted" />
                          ) : (
                            <button
                              type="button"
                              onClick={() => toggleBlockDone(blk)}
                              className="text-ink-muted hover:text-accent"
                            >
                              {blk.is_completed ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                              ) : (
                                <Circle className="h-4 w-4" />
                              )}
                            </button>
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[13px] font-medium ${
                                blk.is_completed
                                  ? "text-ink-muted line-through"
                                  : isBreak
                                    ? "text-ink-secondary"
                                    : "text-ink"
                              }`}
                            >
                              {blk.title}
                            </span>
                            {blk.priority_level && <PriorityBadge level={blk.priority_level} />}
                            {blk.category && (
                              <span className="rounded border border-border bg-canvas px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary">
                                {blk.category}
                              </span>
                            )}
                            {blk.is_locked && (
                              <span className="inline-flex items-center gap-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">
                                <Lock className="h-2.5 w-2.5" />
                                Pinned
                              </span>
                            )}
                          </div>
                          {blk.notes && (
                            <p className="mt-1 text-xs leading-4 text-ink-muted">{blk.notes}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleLock(blk)}
                          title={blk.is_locked ? "Unlock block" : "Pin block"}
                          className="rounded p-1.5 text-ink-muted hover:bg-canvas hover:text-ink"
                        >
                          {blk.is_locked ? (
                            <Lock className="h-3.5 w-3.5 text-accent" />
                          ) : (
                            <LockOpen className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingBlock(blk);
                            setEditModalOpen(true);
                          }}
                          title="Edit time block"
                          className="rounded p-1.5 text-ink-muted hover:bg-canvas hover:text-ink"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(blk)}
                          title="Remove from schedule"
                          className="rounded p-1.5 text-ink-muted hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>

        {/* Unscheduled Task Drawer */}
        <div className="lg:col-span-4">
          <Card>
            <CardHeader
              title="Unscheduled Pending Tasks"
              subtitle="Click + to manually append to this day"
            />
            {unscheduledTasks.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-ink-muted">
                Every pending task has a block on this schedule.
              </div>
            ) : (
              <div className="divide-y divide-border">
                {unscheduledTasks.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between gap-2 px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-ink">{t.title}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-muted">
                        <span>{t.priority_level}</span>
                        <span>·</span>
                        <span className="tabular-nums">{formatDuration(t.estimated_minutes)}</span>
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => quickScheduleTask(t)}
                    >
                      <Plus className="h-3 w-3" />
                      <span>Place</span>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      <BlockEditModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        block={editingBlock}
        scheduleDate={scheduleDate}
        onSave={saveBlockModal}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Remove schedule block"
        description={`Remove "${deleteTarget?.title}" (${deleteTarget?.start_time}–${deleteTarget?.end_time}) from ${scheduleDate}?`}
        confirmLabel="Remove"
      />
    </div>
  );
}
