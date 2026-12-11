export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

export function formatDueLabel(iso: string | null): {
  text: string;
  isOverdue: boolean;
  isSoon: boolean;
} {
  if (!iso) return { text: "No deadline", isOverdue: false, isSoon: false };
  const due = new Date(iso);
  const now = new Date();
  const diffMs = due.getTime() - now.getTime();
  const diffHours = diffMs / 3600000;

  const timeStr = due.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const dateKey = toLocalDateKey(due);
  const todayKey = toLocalDateKey(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const tomorrowKey = toLocalDateKey(tomorrow);

  if (diffMs < 0) {
    const absH = Math.abs(diffHours);
    if (absH < 24) {
      return { text: `Overdue · ${Math.max(1, Math.round(absH))}h ago`, isOverdue: true, isSoon: false };
    }
    return {
      text: `Overdue · ${due.toLocaleDateString([], { month: "short", day: "numeric" })}`,
      isOverdue: true,
      isSoon: false,
    };
  }
  if (dateKey === todayKey) {
    return { text: `Today, ${timeStr}`, isOverdue: false, isSoon: true };
  }
  if (dateKey === tomorrowKey) {
    return { text: `Tomorrow, ${timeStr}`, isOverdue: false, isSoon: true };
  }
  return {
    text: `${due.toLocaleDateString([], { month: "short", day: "numeric" })}, ${timeStr}`,
    isOverdue: false,
    isSoon: diffHours <= 48,
  };
}

export function toDatetimeLocalValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function getGreeting(name: string): string {
  const hour = new Date().getHours();
  const first = name.split(" ")[0] || "there";
  if (hour < 12) return `Good morning, ${first}`;
  if (hour < 17) return `Good afternoon, ${first}`;
  return `Good evening, ${first}`;
}
