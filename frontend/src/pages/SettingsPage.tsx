import React, { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { api } from "../lib/api";
import type { UserSettings } from "../types";
import { Card, CardHeader } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { ListSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/Toast";

export function SettingsPage() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const res = await api.get<UserSettings>("/api/settings");
        if (active) setSettings(res);
      } catch (err) {
        toast(err instanceof Error ? err.message : "Failed to load settings", "error");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [toast]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    if (settings.work_end_time <= settings.work_start_time) {
      toast("Work end time must be after work start time", "error");
      return;
    }

    setSaving(true);
    try {
      const updated = await api.patch<UserSettings>("/api/settings", {
        work_start_time: settings.work_start_time,
        work_end_time: settings.work_end_time,
        daily_capacity_minutes: settings.daily_capacity_minutes,
        break_minutes: settings.break_minutes,
        max_focus_minutes: settings.max_focus_minutes,
        reminders_enabled: settings.reminders_enabled,
        deadline_lead_minutes: settings.deadline_lead_minutes,
        pre_task_reminder_minutes: settings.pre_task_reminder_minutes,
        overdue_alerts_enabled: settings.overdue_alerts_enabled,
        schedule_change_alerts_enabled: settings.schedule_change_alerts_enabled,
        categories: settings.categories,
      });
      setSettings(updated);
      toast("Settings saved");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save settings", "error");
    } finally {
      setSaving(false);
    }
  };

  const addCategory = () => {
    if (!settings) return;
    const trimmed = newCategory.trim();
    if (!trimmed) return;
    if (settings.categories.includes(trimmed)) {
      setNewCategory("");
      return;
    }
    setSettings({
      ...settings,
      categories: [...settings.categories, trimmed],
    });
    setNewCategory("");
  };

  const removeCategory = (cat: string) => {
    if (!settings || settings.categories.length <= 1) {
      toast("Keep at least one category", "info");
      return;
    }
    setSettings({
      ...settings,
      categories: settings.categories.filter((c) => c !== cat),
    });
  };

  if (loading || !settings) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">Settings</h1>
        <Card>
          <ListSkeleton rows={6} />
        </Card>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">Settings</h1>
          <p className="mt-0.5 text-xs text-ink-muted">
            Configure availability, scheduling constraints, reminder rules, and categories.
          </p>
        </div>
        <Button type="submit" variant="primary" loading={saving}>
          Save Preferences
        </Button>
      </div>

      {/* Working Hours & Scheduling */}
      <Card>
        <CardHeader
          title="Working Hours & Focus Limits"
          subtitle="Used by the Daily Schedule Generator and workload prioritization"
        />
        <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">
              Workday Start
            </label>
            <input
              type="time"
              value={settings.work_start_time}
              onChange={(e) =>
                setSettings({ ...settings, work_start_time: e.target.value })
              }
              className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink tabular-nums focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">
              Workday End
            </label>
            <input
              type="time"
              value={settings.work_end_time}
              onChange={(e) =>
                setSettings({ ...settings, work_end_time: e.target.value })
              }
              className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink tabular-nums focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">
              Daily Focus Capacity (minutes)
            </label>
            <input
              type="number"
              min={60}
              max={960}
              step={30}
              value={settings.daily_capacity_minutes}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  daily_capacity_minutes: Number(e.target.value),
                })
              }
              className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink tabular-nums focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">
              Max Continuous Focus Block (minutes)
            </label>
            <input
              type="number"
              min={25}
              max={240}
              step={5}
              value={settings.max_focus_minutes}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  max_focus_minutes: Number(e.target.value),
                })
              }
              className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink tabular-nums focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">
              Break Between Focus Blocks (minutes)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              step={5}
              value={settings.break_minutes}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  break_minutes: Number(e.target.value),
                })
              }
              className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink tabular-nums focus:border-accent focus:outline-none"
            />
          </div>
        </div>
      </Card>

      {/* Reminder Preferences */}
      <Card>
        <CardHeader
          title="Smart Reminder Preferences"
          subtitle="Control deadline alerts, overdue warnings, and schedule notifications"
        />
        <div className="space-y-4 p-5">
          <label className="flex cursor-pointer items-center justify-between gap-4">
            <div>
              <div className="text-[13px] font-medium text-ink">Enable Smart Reminders</div>
              <div className="text-xs text-ink-muted">
                Surface timely notifications in the top workspace bar
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.reminders_enabled}
              onChange={(e) =>
                setSettings({ ...settings, reminders_enabled: e.target.checked })
              }
              className="h-4 w-4 rounded border-border-strong text-accent focus:ring-accent"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 border-t border-border pt-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-secondary">
                Deadline Warning Window
              </label>
              <select
                value={settings.deadline_lead_minutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    deadline_lead_minutes: Number(e.target.value),
                  })
                }
                className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-ink focus:border-accent focus:outline-none"
              >
                <option value={120}>2 hours before due</option>
                <option value={360}>6 hours before due</option>
                <option value={720}>12 hours before due</option>
                <option value={1440}>24 hours before due</option>
                <option value={2880}>48 hours before due</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink-secondary">
                Pre-Block Reminder Lead Time
              </label>
              <select
                value={settings.pre_task_reminder_minutes}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    pre_task_reminder_minutes: Number(e.target.value),
                  })
                }
                className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-ink focus:border-accent focus:outline-none"
              >
                <option value={5}>5 minutes before start</option>
                <option value={10}>10 minutes before start</option>
                <option value={15}>15 minutes before start</option>
                <option value={30}>30 minutes before start</option>
              </select>
            </div>
          </div>

          <div className="space-y-3 border-t border-border pt-4">
            <label className="flex cursor-pointer items-center justify-between gap-4">
              <span className="text-[13px] text-ink">Alert on overdue tasks</span>
              <input
                type="checkbox"
                checked={settings.overdue_alerts_enabled}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    overdue_alerts_enabled: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-border-strong text-accent focus:ring-accent"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-4">
              <span className="text-[13px] text-ink">
                Notify when daily schedule changes
              </span>
              <input
                type="checkbox"
                checked={settings.schedule_change_alerts_enabled}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    schedule_change_alerts_enabled: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-border-strong text-accent focus:ring-accent"
              />
            </label>
          </div>
        </div>
      </Card>

      {/* Categories */}
      <Card>
        <CardHeader
          title="Task Categories & Projects"
          subtitle="Organize tasks and measure time spent across focus areas"
        />
        <div className="space-y-3 p-5">
          <div className="flex flex-wrap gap-2">
            {settings.categories.map((cat) => (
              <span
                key={cat}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-canvas px-2.5 py-1 text-xs font-medium text-ink"
              >
                <span>{cat}</span>
                <button
                  type="button"
                  onClick={() => removeCategory(cat)}
                  className="text-ink-muted hover:text-red-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCategory();
                }
              }}
              placeholder="Add category (e.g., Research)"
              className="h-9 flex-1 rounded-md border border-border bg-surface px-3 text-[13px] text-ink focus:border-accent focus:outline-none"
            />
            <Button type="button" variant="secondary" onClick={addCategory}>
              <Plus className="h-3.5 w-3.5" />
              <span>Add</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* AI Integration Mode Status */}
      <Card>
        <CardHeader
          title="AI Engine Configuration"
          subtitle="Prioritization and scheduling run deterministically; conversational synthesis supports Live LLM or Demo AI Mode"
        />
        <div className="flex items-center justify-between gap-4 p-5 text-xs">
          <div>
            <div className="font-medium text-ink">
              Current Mode:{" "}
              {settings.ai_mode === "live"
                ? `Live AI (${settings.ai_provider})`
                : "Demo AI Mode (Local Rule-Grounded Engine)"}
            </div>
            <p className="mt-1 text-ink-muted">
              Set <code className="rounded bg-canvas px-1 py-0.5">OPENAI_API_KEY</code> or{" "}
              <code className="rounded bg-canvas px-1 py-0.5">GEMINI_API_KEY</code> in{" "}
              <code className="rounded bg-canvas px-1 py-0.5">backend/.env</code> to enable live LLM synthesis.
            </p>
          </div>
        </div>
      </Card>
    </form>
  );
}
