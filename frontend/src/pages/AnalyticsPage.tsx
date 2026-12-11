import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../lib/api";
import type { AnalyticsData } from "../types";
import { Card, CardHeader } from "../components/ui/Card";
import { ListSkeleton } from "../components/ui/Skeleton";
import { useToast } from "../components/ui/Toast";

export function AnalyticsPage() {
  const { toast } = useToast();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const res = await api.get<AnalyticsData>("/api/analytics");
        if (active) setData(res);
      } catch (err) {
        toast(err instanceof Error ? err.message : "Failed to load analytics", "error");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [toast]);

  if (loading || !data) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">
            Productivity Analytics
          </h1>
          <p className="mt-0.5 text-xs text-ink-muted">
            Measuring completion rate, weekly output, and time allocation by category.
          </p>
        </div>
        <Card>
          <ListSkeleton rows={6} />
        </Card>
      </div>
    );
  }

  const { summary, weekly_trend, category_breakdown, priority_distribution } = data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-ink tracking-[-0.02em]">
          Productivity Analytics
        </h1>
        <p className="mt-0.5 text-xs text-ink-muted">
          Real-time metrics calculated from your completed, pending, and overdue tasks.
        </p>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Completed
          </div>
          <div className="mt-1 text-2xl font-semibold text-ink tabular-nums">
            {summary.completed_count}
          </div>
          <div className="text-xs text-ink-muted tabular-nums">
            {summary.total_completed_hours}h focused
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Pending
          </div>
          <div className="mt-1 text-2xl font-semibold text-ink tabular-nums">
            {summary.pending_count}
          </div>
          <div className="text-xs text-ink-muted tabular-nums">
            {summary.total_pending_hours}h remaining
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Overdue
          </div>
          <div
            className={`mt-1 text-2xl font-semibold tabular-nums ${
              summary.overdue_count > 0 ? "text-red-700" : "text-ink"
            }`}
          >
            {summary.overdue_count}
          </div>
          <div className="text-xs text-ink-muted">
            {summary.overdue_count > 0 ? "Past due date" : "Zero overdue"}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-surface px-4 py-3 shadow-card">
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            Completion Rate
          </div>
          <div className="mt-1 text-2xl font-semibold text-ink tabular-nums">
            {summary.completion_rate}%
          </div>
          <div className="text-xs text-ink-muted tabular-nums">
            of {summary.total_tasks} total tasks
          </div>
        </div>

        <div className="col-span-2 rounded-lg border border-border bg-surface px-4 py-3 shadow-card lg:col-span-1">
          <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">
            In Progress
          </div>
          <div className="mt-1 text-2xl font-semibold text-ink tabular-nums">
            {summary.in_progress_count}
          </div>
          <div className="text-xs text-ink-muted">Active right now</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Weekly Productivity Trend */}
        <Card className="lg:col-span-7">
          <CardHeader
            title="Weekly Productivity Trend"
            subtitle="Tasks completed and focused hours over the last 7 days"
          />
          <div className="h-72 p-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weekly_trend} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E6E6E3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#71717A", fontSize: 12 }}
                  axisLine={{ stroke: "#E6E6E3" }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "#71717A", fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#FFFFFF",
                    borderColor: "#E6E6E3",
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey="completed"
                  name="Tasks Completed"
                  fill="#2B5B84"
                  radius={[4, 4, 0, 0]}
                  barSize={24}
                />
                <Bar
                  dataKey="focus_hours"
                  name="Focus Hours"
                  fill="#94A3B8"
                  radius={[4, 4, 0, 0]}
                  barSize={24}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        {/* Time by Category */}
        <Card className="lg:col-span-5">
          <CardHeader
            title="Time Allocated by Category"
            subtitle="Completed vs. remaining planned hours"
          />
          <div className="h-72 p-4">
            {category_breakdown.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-ink-muted">
                No category data available yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={category_breakdown}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E6E6E3" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fill: "#71717A", fontSize: 11 }}
                    axisLine={{ stroke: "#E6E6E3" }}
                    tickLine={false}
                    unit="h"
                  />
                  <YAxis
                    type="category"
                    dataKey="category"
                    width={90}
                    tick={{ fill: "#18181B", fontSize: 12 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      borderColor: "#E6E6E3",
                      borderRadius: 6,
                      fontSize: 12,
                    }}
                  />
                  <Bar
                    dataKey="completed_hours"
                    name="Completed (h)"
                    stackId="a"
                    fill="#2B5B84"
                    barSize={18}
                  />
                  <Bar
                    dataKey="planned_hours"
                    name="Planned (h)"
                    stackId="a"
                    fill="#D4D4CF"
                    radius={[0, 4, 4, 0]}
                    barSize={18}
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      {/* Breakdown Table + Active Priority Distribution */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8">
          <CardHeader title="Category Breakdown" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-canvas text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium">Tasks</th>
                  <th className="px-4 py-2.5 font-medium">Completed</th>
                  <th className="px-4 py-2.5 font-medium">Planned</th>
                  <th className="px-4 py-2.5 font-medium">Total Hours</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {category_breakdown.map((row) => (
                  <tr key={row.category}>
                    <td className="px-4 py-2.5 font-medium text-ink">{row.category}</td>
                    <td className="px-4 py-2.5 text-ink-secondary tabular-nums">
                      {row.task_count}
                    </td>
                    <td className="px-4 py-2.5 text-ink-secondary tabular-nums">
                      {row.completed_hours}h
                    </td>
                    <td className="px-4 py-2.5 text-ink-secondary tabular-nums">
                      {row.planned_hours}h
                    </td>
                    <td className="px-4 py-2.5 font-medium text-ink tabular-nums">
                      {row.total_hours}h
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="lg:col-span-4">
          <CardHeader
            title="Active Priority Load"
            subtitle="Open tasks grouped by calculated urgency"
          />
          <div className="space-y-3 p-4">
            {priority_distribution.map((item) => {
              const total = Math.max(summary.pending_count, 1);
              const pct = Math.round((item.count / total) * 100);
              return (
                <div key={item.priority}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">{item.priority}</span>
                    <span className="text-ink-muted tabular-nums">
                      {item.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
                    <div
                      className={`h-full rounded-full ${
                        item.priority === "Critical"
                          ? "bg-[#B42318]"
                          : item.priority === "High"
                            ? "bg-[#B54708]"
                            : item.priority === "Medium"
                              ? "bg-accent"
                              : "bg-zinc-400"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
