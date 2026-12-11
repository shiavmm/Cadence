import React, { useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bell,
  CalendarDays,
  CheckCheck,
  CheckSquare,
  Clock,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Settings,
  X,
} from "lucide-react";
import { useAuth } from "../../lib/auth";
import { api } from "../../lib/api";
import { toLocalDateKey } from "../../lib/date";
import type { NotificationItem, Task, TaskPayload, UserSettings } from "../../types";
import { Button } from "../ui/Button";
import { TaskModal } from "../tasks/TaskModal";
import { useToast } from "../ui/Toast";

const NAV_ITEMS = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/tasks", label: "My Tasks", icon: CheckSquare, end: false },
  { to: "/schedule", label: "Today's Schedule", icon: Clock, end: false },
  { to: "/calendar", label: "Calendar", icon: CalendarDays, end: false },
  { to: "/assistant", label: "AI Assistant", icon: MessageSquare, end: false },
  { to: "/analytics", label: "Analytics", icon: BarChart3, end: false },
  { to: "/settings", label: "Settings", icon: Settings, end: false },
];

export interface OutletContextData {
  openQuickAdd: (defaultDate?: string) => void;
  openTaskEdit: (task: Task) => void;
  refreshNotifications: () => void;
  tasksVersion: number;
  bumpTasksVersion: () => void;
}

export function AppShell() {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [defaultTaskDate, setDefaultTaskDate] = useState<string | undefined>(undefined);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [categories, setCategories] = useState<string[]>([
    "Deep Work",
    "Academics",
    "Engineering",
    "Meetings",
    "Personal",
  ]);
  const [tasksVersion, setTasksVersion] = useState(0);
  const notifRef = useRef<HTMLDivElement>(null);

  const bumpTasksVersion = useCallback(() => {
    setTasksVersion((v) => v + 1);
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const data = await api.get<NotificationItem[]>(
        `/api/reminders?local_date=${toLocalDateKey()}`
      );
      setNotifications(data);
    } catch {
      // silent background refresh
    }
  }, []);

  const loadSharedMeta = useCallback(async () => {
    try {
      const [tasksRes, settingsRes] = await Promise.all([
        api.get<Task[]>("/api/tasks"),
        api.get<UserSettings>("/api/settings"),
      ]);
      setAllTasks(tasksRes);
      if (settingsRes.categories?.length) setCategories(settingsRes.categories);
    } catch {
      // ignore if unauthenticated
    }
  }, []);

  useEffect(() => {
    refreshNotifications();
    loadSharedMeta();
  }, [refreshNotifications, loadSharedMeta, tasksVersion]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markRead = async (id: string) => {
    await api.post(`/api/reminders/${id}/read`);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
    );
  };

  const markAllRead = async () => {
    await api.post("/api/reminders/read-all");
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    toast("All reminders marked as read", "info");
  };

  const openQuickAdd = (defaultDate?: string) => {
    setEditingTask(null);
    setDefaultTaskDate(defaultDate);
    setQuickAddOpen(true);
  };

  const openTaskEdit = (task: Task) => {
    setEditingTask(task);
    setDefaultTaskDate(undefined);
    setQuickAddOpen(true);
  };

  const handleSaveTask = async (payload: TaskPayload, taskId?: string) => {
    if (taskId) {
      await api.patch(`/api/tasks/${taskId}`, payload);
      toast("Task updated and priority recalculated");
    } else {
      await api.post("/api/tasks", payload);
      toast("Task created and prioritized");
    }
    bumpTasksVersion();
    refreshNotifications();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex h-14 items-center justify-between border-b border-border px-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-xs font-semibold text-white">
              C
            </div>
            <div>
              <div className="text-[13px] font-semibold leading-none text-ink">
                Cadence
              </div>
              <div className="mt-0.5 text-[11px] leading-none text-ink-muted">
                Personal Planner
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded p-1 text-ink-muted hover:bg-canvas lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-3">
          <Button
            variant="primary"
            className="w-full justify-start"
            onClick={() => {
              setMobileOpen(false);
              openQuickAdd();
            }}
          >
            <Plus className="h-4 w-4" />
            <span>Quick Add Task</span>
          </Button>
        </div>

        <nav className="space-y-0.5 px-2.5">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors ${
                  isActive
                    ? "bg-surface text-ink shadow-card border border-border"
                    : "text-ink-secondary hover:bg-black/[0.03] hover:text-ink border border-transparent"
                }`
              }
            >
              <Icon className="h-4 w-4 stroke-[1.75]" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div className="border-t border-border p-3">
        <div className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5">
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-ink">{user?.name}</div>
            <div className="truncate text-[11px] text-ink-muted">{user?.email}</div>
          </div>
          <button
            type="button"
            title="Sign out"
            onClick={() => {
              logout();
              navigate("/login");
            }}
            className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-canvas text-ink">
      {/* Desktop Sidebar */}
      <aside className="hidden w-60 shrink-0 border-r border-border bg-sidebar lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-ink/25"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 border-r border-border bg-sidebar">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-canvas/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-md border border-border bg-surface p-1.5 text-ink-secondary hover:text-ink lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span className="text-xs font-medium text-ink-muted">
              {new Date().toLocaleDateString([], {
                weekday: "long",
                month: "long",
                day: "numeric",
              })}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((o) => !o);
                  refreshNotifications();
                }}
                className="relative flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 text-xs font-medium text-ink-secondary hover:border-border-strong hover:text-ink"
              >
                <Bell className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Reminders</span>
                {unreadCount > 0 && (
                  <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-accent px-1 text-[10px] font-semibold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-lg border border-border bg-surface shadow-popover">
                  <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-ink">
                      Smart Reminders
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-accent hover:underline"
                      >
                        <CheckCheck className="h-3 w-3" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 divide-y divide-border overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="px-4 py-8 text-center text-xs text-ink-muted">
                        No active reminders right now.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={() => {
                            if (!n.is_read) markRead(n.id);
                          }}
                          className={`cursor-pointer px-3.5 py-2.5 transition-colors hover:bg-canvas ${
                            n.is_read ? "opacity-65" : "bg-accent-soft/25"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-medium text-ink">
                              {n.title}
                            </span>
                            <span
                              className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                                n.severity === "critical"
                                  ? "bg-red-600"
                                  : n.severity === "warning"
                                    ? "bg-amber-500"
                                    : "bg-accent"
                              }`}
                            />
                          </div>
                          <p className="mt-0.5 text-[11px] leading-4 text-ink-secondary">
                            {n.message}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <Button
              variant="primary"
              size="sm"
              className="hidden sm:inline-flex"
              onClick={() => openQuickAdd()}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Task</span>
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
          <Outlet
            context={
              {
                openQuickAdd,
                openTaskEdit,
                refreshNotifications,
                tasksVersion,
                bumpTasksVersion,
              } satisfies OutletContextData
            }
          />
        </main>
      </div>

      <TaskModal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        initialTask={editingTask}
        allTasks={allTasks}
        categories={categories}
        defaultDate={defaultTaskDate}
        onSave={handleSaveTask}
      />
    </div>
  );
}
