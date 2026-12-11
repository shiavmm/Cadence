import type { PriorityLevel } from "../../types";

const STYLES: Record<PriorityLevel, { pill: string; dot: string }> = {
  Critical: {
    pill: "bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]",
    dot: "bg-[#B42318]",
  },
  High: {
    pill: "bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]",
    dot: "bg-[#B54708]",
  },
  Medium: {
    pill: "bg-[#EFF6FA] text-[#2B5B84] border-[#C7DCEB]",
    dot: "bg-[#2B5B84]",
  },
  Low: {
    pill: "bg-[#F4F4F5] text-[#52525B] border-[#E4E4E7]",
    dot: "bg-[#71717A]",
  },
};

export function PriorityBadge({
  level,
  score,
}: {
  level: PriorityLevel;
  score?: number;
}) {
  const s = STYLES[level] || STYLES.Medium;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-[11px] font-medium leading-4 tabular-nums ${s.pill}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      <span>{level}</span>
      {score !== undefined && score > 0 && (
        <span className="opacity-70">· {Math.round(score)}</span>
      )}
    </span>
  );
}
