import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ChevronLeft, ChevronRight, Clock, Plus } from "lucide-react";
import { api } from "../lib/api";
import { formatDuration, toLocalDateKey } from "../lib/date";
import type { ScheduleBlock, Task } from "../types";
import type { OutletContextData } from "../components/layout/AppShell";
import { Card, CardHeader } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { PriorityBadge } from "../components/tasks/PriorityBadge";
import { useToast } from "../components/ui/Toast";

function buildMonthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const startOffset = first.getDay(); // Sunday = 0
  const start = new Date(year, month, 1 - startOffset);
  return Array.from({ length: 42 }).map((_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

function buildWeekDays(anchor: Date): Date[] {
  const start = new Date(anchor);
  start.setDate(anchor.getDate() - anchor.getDay());
  return Array.from({ length: 7 }).map((_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

export function CalendarPage() {
  const { toast } = useToast();
  const { openQuickAdd, openTaskEdit, tasksVersion } =
    useOutletContext<OutletContextData>();

  const [viewMode, setViewMode] = useState<"month" | "week">("month");
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [selectedKey, setSelectedKey] = useState(() => toLocalDateKey());
  const [tasks, setTasks] = useState<Task[]>([]);
  const [blocks, setBlocks] = useState<ScheduleBlock[]>([]);

  const gridDates =
    viewMode === "month"
      ? buildMonthGrid(cursorDate.getFullYear(), cursorDate.getMonth())
      : buildWeekDays(cursorDate);

  const startKey = toLocalDateKey(gridDates[0]);
  const endKey = toLocalDateKey(gridDates[gridDates.length - 1]);

  const loadCalendar = useCallback(async () => {
    try {
      const [tRes, bRes] = await Promise.all([
        api.get<Task[]>("/api/tasks"),
        api.get<ScheduleBlock[]>(`/api/schedule?start_date=${startKey}&end_date=${endKey}`),
      ]);
      setTasks(tRes);
      setBlocks(bRes);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load calendar", "error");
    }
  }, [startKey, endKey, toast]);

  useEffect(() => {
    loadCalendar();
  }, [loadCalendar, tasksVersion]);

  const tasksByDay: Record<string, Task[]> = {};
  for (const t of tasks) {
    if (!t.due_at) continue;
    const key = toLocalDateKey(new Date(t.due_at));
    tasksByDay[key] = tasksByDay[key] || [];
    tasksByDay[key].push(t);
  }

  const blocksByDay: Record<string, ScheduleBlock[]> = {};
  for (const b of blocks) {
    blocksByDay[b.schedule_date] = blocksByDay[b.schedule_date] || [];
    blocksByDay[b.schedule_date].push(b);
  }

  const stepPeriod = (dir: -1 | 1) => {
    const d = new Date(cursorDate);
    if (viewMode === "month") {
      d.setMonth(d.getMonth() + dir);
    } else {
      d.setDate(d.getDate() + dir * 7);
    }
    setCursorDate(d);
  };

  const todayKey = toLocalDateKey();
  const selectedTasks = tasksByDay[selectedKey] || [];
  const selectedBlocks = blocksByDay[selectedKey] || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">Calendar</h1>
          <p className="mt-0.5 text-xs text-ink-muted">
            Unified view of task deadlines and scheduled focus blocks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-border bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("month")}
              className={`rounded px-2.5 py-1 font-medium ${
                viewMode === "month"
                  ? "bg-canvas text-ink"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => setViewMode("week")}
              className={`rounded px-2.5 py-1 font-medium ${
                viewMode === "week"
                  ? "bg-canvas text-ink"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              Week
            </button>
          </div>

          <div className="flex items-center rounded-md border border-border bg-surface">
            <button
              type="button"
              onClick={() => stepPeriod(-1)}
              className="p-2 text-ink-secondary hover:bg-canvas"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[130px] text-center text-xs font-medium text-ink">
              {cursorDate.toLocaleDateString([], { month: "long", year: "numeric" })}
            </span>
            <button
              type="button"
              onClick={() => stepPeriod(1)}
              className="p-2 text-ink-secondary hover:bg-canvas"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              const now = new Date();
              setCursorDate(now);
              setSelectedKey(toLocalDateKey(now));
            }}
          >
            Today
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Calendar Grid */}
        <Card className="overflow-hidden lg:col-span-8">
          <div className="grid grid-cols-7 border-b border-border bg-canvas/80 text-center text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-border">
            {gridDates.map((d) => {
              const key = toLocalDateKey(d);
              const isCurrentMonth = d.getMonth() === cursorDate.getMonth();
              const isToday = key === todayKey;
              const isSelected = key === selectedKey;
              const dayTasks = tasksByDay[key] || [];
              const dayBlocks = (blocksByDay[key] || []).filter(
                (b) => b.block_type !== "break"
              );

              return (
                <div
                  key={key}
                  onClick={() => setSelectedKey(key)}
                  className={`min-h-[96px] cursor-pointer p-2 transition-colors ${
                    isSelected
                      ? "bg-accent-soft/45"
                      : isCurrentMonth || viewMode === "week"
                        ? "bg-surface hover:bg-canvas/50"
                        : "bg-canvas/50 text-ink-muted"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs tabular-nums ${
                        isToday
                          ? "bg-accent font-semibold text-white"
                          : isSelected
                            ? "font-semibold text-accent"
                            : "text-ink-secondary"
                      }`}
                    >
                      {d.getDate()}
                    </span>
                    {dayBlocks.length > 0 && (
                      <span className="text-[10px] text-ink-muted tabular-nums">
                        {dayBlocks.length} blk
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 space-y-1">
                    {dayTasks.slice(0, 2).map((t) => (
                      <div
                        key={t.id}
                        className={`truncate rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                          t.status === "Completed"
                            ? "border-border bg-canvas text-ink-muted line-through"
                            : t.priority_level === "Critical"
                              ? "border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]"
                              : t.priority_level === "High"
                                ? "border-[#FEDF89] bg-[#FFFAEB] text-[#B54708]"
                                : "border-border bg-canvas text-ink-secondary"
                        }`}
                      >
                        {t.title}
                      </div>
                    ))}
                    {dayTasks.length > 2 && (
                      <div className="px-1 text-[10px] text-ink-muted">
                        +{dayTasks.length - 2} more
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Selected Day Details */}
        <div className="space-y-4 lg:col-span-4">
          <Card>
            <CardHeader
              title={selectedKey}
              subtitle={`${selectedTasks.length} due · ${selectedBlocks.length} scheduled blocks`}
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openQuickAdd(selectedKey)}
                >
                  <Plus className="h-3 w-3" />
                  <span>Add Task</span>
                </Button>
              }
            />

            <div className="divide-y divide-border">
              <div className="p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">Tasks Due</span>
                </div>
                {selectedTasks.length === 0 ? (
                  <p className="text-xs text-ink-muted">No deadlines on this day.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedTasks.map((t) => (
                      <div
                        key={t.id}
                        onClick={() => openTaskEdit(t)}
                        className="cursor-pointer rounded-md border border-border bg-canvas/50 p-2.5 hover:bg-canvas"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={`text-xs font-medium ${
                              t.status === "Completed"
                                ? "text-ink-muted line-through"
                                : "text-ink"
                            }`}
                          >
                            {t.title}
                          </span>
                          <PriorityBadge level={t.priority_level} />
                        </div>
                        <div className="mt-1 text-[11px] text-ink-muted">
                          {t.category} · {formatDuration(t.estimated_minutes)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">Scheduled Blocks</span>
                  <Link
                    to={`/schedule?date=${selectedKey}`}
                    className="text-[11px] font-medium text-accent hover:underline"
                  >
                    Open Day Timeline
                  </Link>
                </div>
                {selectedBlocks.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    No blocks scheduled for {selectedKey}.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedBlocks.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-2 rounded border border-border px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Clock className="h-3 w-3 shrink-0 text-ink-muted" />
                          <span className="truncate font-medium text-ink">{b.title}</span>
                        </div>
                        <span className="shrink-0 text-[11px] text-ink-muted tabular-nums">
                          {b.start_time}–{b.end_time}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
