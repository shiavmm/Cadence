import { useEffect, useState } from "react";
import { useNavigate, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { api } from "../lib/api";
import type { Task, TaskPayload, UserSettings } from "../types";
import type { OutletContextData } from "../components/layout/AppShell";
import { Card, CardHeader } from "../components/ui/Card";
import { ListSkeleton } from "../components/ui/Skeleton";
import { TaskForm } from "../components/tasks/TaskForm";
import { PriorityBadge } from "../components/tasks/PriorityBadge";
import { useToast } from "../components/ui/Toast";

export function TaskEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { bumpTasksVersion, refreshNotifications } = useOutletContext<OutletContextData>();

  const [task, setTask] = useState<Task | null>(null);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<string[]>([
    "Deep Work",
    "Academics",
    "Engineering",
    "Meetings",
    "Personal",
  ]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [tasksRes, settingsRes] = await Promise.all([
          api.get<Task[]>("/api/tasks"),
          api.get<UserSettings>("/api/settings"),
        ]);
        if (!active) return;
        setAllTasks(tasksRes);
        if (settingsRes.categories?.length) setCategories(settingsRes.categories);
        if (id) {
          const found = await api.get<Task>(`/api/tasks/${id}`);
          if (active) setTask(found);
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : "Failed to load task", "error");
        navigate("/tasks");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [id, navigate, toast]);

  const handleSubmit = async (payload: TaskPayload) => {
    if (id) {
      await api.patch(`/api/tasks/${id}`, payload);
      toast("Task updated and priority recalculated");
    } else {
      await api.post("/api/tasks", payload);
      toast("Task created and prioritized");
    }
    bumpTasksVersion();
    refreshNotifications();
    navigate("/tasks");
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back</span>
      </button>

      <div>
        <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">
          {id ? "Edit Task" : "Create New Task"}
        </h1>
        <p className="mt-0.5 text-xs text-ink-muted">
          Configure task metadata, dependencies, and estimated effort.
        </p>
      </div>

      {task && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
          <div>
            <div className="text-xs font-medium text-ink">Current AI Priority Evaluation</div>
            <p className="mt-0.5 text-xs text-ink-secondary">{task.priority_reason}</p>
          </div>
          <PriorityBadge level={task.priority_level} score={task.priority_score} />
        </div>
      )}

      <Card>
        <CardHeader title="Task Details" />
        <div className="p-5">
          {loading ? (
            <ListSkeleton rows={5} />
          ) : (
            <TaskForm
              initialTask={task}
              allTasks={allTasks}
              categories={categories}
              onSubmit={handleSubmit}
              onCancel={() => navigate("/tasks")}
              submitLabel={id ? "Save Changes" : "Create Task"}
            />
          )}
        </div>
      </Card>
    </div>
  );
}
