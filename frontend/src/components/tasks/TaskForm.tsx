import React, { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import type { Task, TaskPayload, TaskStatus } from "../../types";
import { toDatetimeLocalValue } from "../../lib/date";
import { Button } from "../ui/Button";

interface TaskFormProps {
  initialTask?: Task | null;
  allTasks: Task[];
  categories: string[];
  defaultDate?: string;
  onSubmit: (payload: TaskPayload) => Promise<void>;
  onCancel: () => void;
  submitLabel?: string;
}

export function TaskForm({
  initialTask,
  allTasks,
  categories,
  defaultDate,
  onSubmit,
  onCancel,
  submitLabel = "Save Task",
}: TaskFormProps) {
  const [title, setTitle] = useState(initialTask?.title ?? "");
  const [description, setDescription] = useState(initialTask?.description ?? "");
  const [dueLocal, setDueLocal] = useState(() => {
    if (initialTask?.due_at) return toDatetimeLocalValue(initialTask.due_at);
    if (defaultDate) return `${defaultDate}T17:00`;
    return "";
  });
  const [importance, setImportance] = useState(initialTask?.importance ?? 3);
  const [estimatedMinutes, setEstimatedMinutes] = useState(
    initialTask?.estimated_minutes ?? 60
  );
  const [category, setCategory] = useState(
    initialTask?.category ?? categories[0] ?? "General"
  );
  const [tagsInput, setTagsInput] = useState((initialTask?.tags ?? []).join(", "));
  const [status, setStatus] = useState<TaskStatus>(initialTask?.status ?? "Pending");
  const [dependencyIds, setDependencyIds] = useState<string[]>(
    initialTask?.dependency_ids ?? []
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!categories.includes(category) && categories.length > 0 && !initialTask) {
      setCategory(categories[0]);
    }
  }, [categories, category, initialTask]);

  const candidateDeps = allTasks.filter(
    (t) => t.id !== initialTask?.id && t.status !== "Completed"
  );

  const toggleDep = (id: string) => {
    setDependencyIds((prev) =>
      prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!title.trim()) {
      setError("Please enter a task title.");
      return;
    }
    if (estimatedMinutes < 5 || estimatedMinutes > 720) {
      setError("Estimated time must be between 5 and 720 minutes.");
      return;
    }

    const dueIso = dueLocal ? new Date(dueLocal).toISOString() : null;
    const tags = tagsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim(),
        due_at: dueIso,
        clear_due_at: !dueLocal,
        importance,
        estimated_minutes: Number(estimatedMinutes),
        category,
        tags,
        status,
        dependency_ids: dependencyIds,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save task");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </div>
      )}

      <div>
        <label className="mb-1 block text-xs font-medium text-ink-secondary">
          Task Title <span className="text-red-600">*</span>
        </label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g., Complete Python data pipeline assignment"
          className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
          autoFocus
        />
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-ink-secondary">
          Description
        </label>
        <textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Context, deliverables, or acceptance criteria..."
          className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-secondary">
            Due Date & Time
          </label>
          <input
            type="datetime-local"
            value={dueLocal}
            onChange={(e) => setDueLocal(e.target.value)}
            className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink focus:border-accent focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-secondary">
            Estimated Duration (minutes)
          </label>
          <input
            type="number"
            min={5}
            max={720}
            step={5}
            value={estimatedMinutes}
            onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
            className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink tabular-nums focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink-secondary">
            Category / Project
          </label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-ink focus:border-accent focus:outline-none"
          >
            {Array.from(new Set([...categories, category])).map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-secondary">
            Importance (1–5)
          </label>
          <select
            value={importance}
            onChange={(e) => setImportance(Number(e.target.value))}
            className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-ink focus:border-accent focus:outline-none"
          >
            <option value={1}>1 — Low</option>
            <option value={2}>2 — Moderate</option>
            <option value={3}>3 — Standard</option>
            <option value={4}>4 — High</option>
            <option value={5}>5 — Essential</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-secondary">
            Status
          </label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as TaskStatus)}
            className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-ink focus:border-accent focus:outline-none"
          >
            <option value="Pending">Pending</option>
            <option value="In Progress">In Progress</option>
            <option value="Completed">Completed</option>
          </select>
        </div>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-ink-secondary">
          Tags (comma-separated)
        </label>
        <input
          type="text"
          value={tagsInput}
          onChange={(e) => setTagsInput(e.target.value)}
          placeholder="api, research, sprint-4"
          className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
        />
      </div>

      {candidateDeps.length > 0 && (
        <div>
          <label className="mb-1.5 block text-xs font-medium text-ink-secondary">
            Prerequisites (tasks that must finish before this)
          </label>
          <div className="max-h-28 space-y-1 overflow-y-auto rounded-md border border-border bg-canvas/60 p-2">
            {candidateDeps.map((dep) => (
              <label
                key={dep.id}
                className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-ink-secondary hover:bg-surface"
              >
                <input
                  type="checkbox"
                  checked={dependencyIds.includes(dep.id)}
                  onChange={() => toggleDep(dep.id)}
                  className="rounded border-border-strong text-accent focus:ring-accent"
                />
                <span className="truncate">{dep.title}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-start gap-2 rounded-md border border-accent-border bg-accent-soft/60 px-3 py-2 text-xs text-ink-secondary">
        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
        <span>
          Priority level (Critical, High, Medium, Low) and explanation are calculated
          automatically from your deadline, importance, duration, dependencies, and
          workload.
        </span>
      </div>

      <div className="flex justify-end gap-2 border-t border-border pt-3">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={saving}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
