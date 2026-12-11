import { useCallback, useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  CheckCircle2,
  Circle,
  Clock,
  Info,
  Link2,
  Pencil,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { api } from "../lib/api";
import { formatDueLabel, formatDuration } from "../lib/date";
import type { Task, TaskStatus, UserSettings } from "../types";
import type { OutletContextData } from "../components/layout/AppShell";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { ListSkeleton } from "../components/ui/Skeleton";
import { EmptyState } from "../components/ui/EmptyState";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { PriorityBadge } from "../components/tasks/PriorityBadge";
import { StatusBadge } from "../components/tasks/StatusBadge";
import { useToast } from "../components/ui/Toast";

export function TasksPage() {
  const { toast } = useToast();
  const { openQuickAdd, openTaskEdit, tasksVersion, bumpTasksVersion, refreshNotifications } =
    useOutletContext<OutletContextData>();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [priorityFilter, setPriorityFilter] = useState("All");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [sortBy, setSortBy] = useState("priority_score");
  const [expandedReasonId, setExpandedReasonId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Task | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter !== "All") params.set("status", statusFilter);
      if (priorityFilter !== "All") params.set("priority", priorityFilter);
      if (categoryFilter !== "All") params.set("category", categoryFilter);
      params.set("sort_by", sortBy);
      params.set("sort_dir", sortBy === "due_at" || sortBy === "title" ? "asc" : "desc");

      const [tRes, sRes] = await Promise.all([
        api.get<Task[]>(`/api/tasks?${params.toString()}`),
        api.get<UserSettings>("/api/settings"),
      ]);
      setTasks(tRes);
      setCategories(sRes.categories || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to load tasks", "error");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, priorityFilter, categoryFilter, sortBy, toast]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks, tasksVersion]);

  const cycleStatus = async (task: Task) => {
    const order: TaskStatus[] = ["Pending", "In Progress", "Completed"];
    const next = order[(order.indexOf(task.status) + 1) % order.length];
    await api.patch(`/api/tasks/${task.id}`, { status: next });
    toast(`Moved "${task.title}" to ${next}`);
    bumpTasksVersion();
    refreshNotifications();
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.delete(`/api/tasks/${deleteTarget.id}`);
      toast(`Deleted "${deleteTarget.title}"`);
      setDeleteTarget(null);
      bumpTasksVersion();
      refreshNotifications();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not delete task", "error");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">My Tasks</h1>
          <p className="mt-0.5 text-xs text-ink-muted">
            Manage tasks, tags, dependencies, and inspect AI-calculated priority rationales.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link to="/tasks/new">
            <Button variant="secondary" size="sm">
              Full Editor
            </Button>
          </Link>
          <Button variant="primary" onClick={() => openQuickAdd()}>
            <Plus className="h-3.5 w-3.5" />
            <span>New Task</span>
          </Button>
        </div>
      </div>

      {/* Search & Filters Bar */}
      <Card className="p-3">
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ink-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, description, or tag..."
              className="h-9 w-full rounded-md border border-border bg-surface pl-8 pr-3 text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-2.5 text-xs text-ink focus:border-accent focus:outline-none md:col-span-2"
          >
            <option value="All">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="In Progress">In Progress</option>
            <option value="Completed">Completed</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-2.5 text-xs text-ink focus:border-accent focus:outline-none md:col-span-2"
          >
            <option value="All">All Priorities</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-2.5 text-xs text-ink focus:border-accent focus:outline-none md:col-span-2"
          >
            <option value="All">All Categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            className="h-9 rounded-md border border-border bg-surface px-2.5 text-xs text-ink focus:border-accent focus:outline-none md:col-span-2"
          >
            <option value="priority_score">Sort: Priority</option>
            <option value="due_at">Sort: Due Date</option>
            <option value="estimated_minutes">Sort: Duration</option>
            <option value="title">Sort: Title</option>
          </select>
        </div>
      </Card>

      {/* Task List */}
      <Card>
        {loading ? (
          <ListSkeleton rows={6} />
        ) : tasks.length === 0 ? (
          <EmptyState
            title="No matching tasks found"
            description="Adjust your search or filters, or create a new task."
            action={
              <Button variant="primary" size="sm" onClick={() => openQuickAdd()}>
                Create Task
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {tasks.map((task) => {
              const due = formatDueLabel(task.due_at);
              const isExpanded = expandedReasonId === task.id;
              return (
                <div key={task.id} className="px-4 py-3 hover:bg-canvas/40">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 items-start gap-3">
                      <button
                        type="button"
                        onClick={() => cycleStatus(task)}
                        title="Cycle status: Pending → In Progress → Completed"
                        className="mt-0.5 shrink-0 text-ink-muted hover:text-accent"
                      >
                        {task.status === "Completed" ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                        ) : task.status === "In Progress" ? (
                          <Clock className="h-4 w-4 text-accent" />
                        ) : (
                          <Circle className="h-4 w-4" />
                        )}
                      </button>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openTaskEdit(task)}
                            className={`text-left text-[13px] font-medium hover:text-accent ${
                              task.status === "Completed"
                                ? "text-ink-muted line-through"
                                : "text-ink"
                            }`}
                          >
                            {task.title}
                          </button>
                          <StatusBadge status={task.status} />
                          {task.blocked_by_count > 0 && (
                            <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                              <Link2 className="h-2.5 w-2.5" />
                              Blocked by {task.blocked_by_count}
                            </span>
                          )}
                        </div>

                        {task.description && (
                          <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">
                            {task.description}
                          </p>
                        )}

                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                          <span className="rounded border border-border bg-canvas px-1.5 py-0.5 font-medium text-ink-secondary">
                            {task.category}
                          </span>
                          <span className="tabular-nums">
                            {formatDuration(task.estimated_minutes)}
                          </span>
                          <span
                            className={
                              task.status !== "Completed" && due.isOverdue
                                ? "font-medium text-red-700"
                                : task.status !== "Completed" && due.isSoon
                                  ? "font-medium text-amber-700"
                                  : ""
                            }
                          >
                            {due.text}
                          </span>
                          {task.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-sidebar px-1.5 py-0.5 text-[10px] text-ink-secondary"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
                      <PriorityBadge level={task.priority_level} score={task.priority_score} />
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedReasonId(isExpanded ? null : task.id)
                        }
                        title="View AI priority explanation"
                        className="rounded p-1.5 text-ink-muted hover:bg-canvas hover:text-ink"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openTaskEdit(task)}
                        title="Edit task"
                        className="rounded p-1.5 text-ink-muted hover:bg-canvas hover:text-ink"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(task)}
                        title="Delete task"
                        className="rounded p-1.5 text-ink-muted hover:bg-red-50 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="mt-2.5 ml-7 rounded-md border border-border bg-canvas px-3 py-2 text-xs text-ink-secondary">
                      <span className="font-medium text-ink">Why this priority: </span>
                      {task.priority_reason}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        title="Delete task"
        description={`Are you sure you want to delete "${deleteTarget?.title}"? This action cannot be undone.`}
      />
    </div>
  );
}
