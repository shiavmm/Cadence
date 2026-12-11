import type { TaskStatus } from "../../types";

const STATUS_STYLES: Record<TaskStatus, string> = {
  Pending: "bg-canvas text-ink-secondary border-border",
  "In Progress": "bg-accent-soft text-accent border-accent-border",
  Completed: "bg-[#ECFDF3] text-[#067647] border-[#ABEFC6]",
};

export function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium leading-4 ${STATUS_STYLES[status]}`}
    >
      {status}
    </span>
  );
}
