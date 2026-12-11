import React, { useEffect, useState } from "react";
import type { BlockType, ScheduleBlock } from "../../types";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";

interface BlockEditModalProps {
  open: boolean;
  onClose: () => void;
  block: ScheduleBlock | null;
  scheduleDate: string;
  onSave: (data: {
    id?: string;
    title: string;
    block_type: BlockType;
    start_time: string;
    end_time: string;
    is_locked: boolean;
    notes: string;
  }) => Promise<void>;
}

export function BlockEditModal({
  open,
  onClose,
  block,
  scheduleDate,
  onSave,
}: BlockEditModalProps) {
  const [title, setTitle] = useState("");
  const [blockType, setBlockType] = useState<BlockType>("custom");
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [isLocked, setIsLocked] = useState(true);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (block) {
      setTitle(block.title);
      setBlockType(block.block_type);
      setStartTime(block.start_time);
      setEndTime(block.end_time);
      setIsLocked(block.is_locked);
      setNotes(block.notes || "");
    } else {
      setTitle("");
      setBlockType("custom");
      setStartTime("10:00");
      setEndTime("11:00");
      setIsLocked(true);
      setNotes("");
    }
    setError("");
  }, [block, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!title.trim()) {
      setError("Block title is required.");
      return;
    }
    if (endTime <= startTime) {
      setError("End time must be after start time.");
      return;
    }
    setSaving(true);
    try {
      await onSave({
        id: block?.id,
        title: title.trim(),
        block_type: blockType,
        start_time: startTime,
        end_time: endTime,
        is_locked: isLocked,
        notes: notes.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save schedule block");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={block ? "Adjust Schedule Block" : "Add Time Block"}
      subtitle={`Date: ${scheduleDate}`}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {error}
          </div>
        )}

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-secondary">Title</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g., Team sync or focused study"
            className="h-9 w-full rounded-md border border-border bg-surface px-3 text-[13px] text-ink focus:border-accent focus:outline-none"
          />
        </div>

        {!block && (
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">Block Type</label>
            <select
              value={blockType}
              onChange={(e) => setBlockType(e.target.value as BlockType)}
              className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-ink focus:border-accent focus:outline-none"
            >
              <option value="custom">Custom / Meeting</option>
              <option value="break">Break / Buffer</option>
              <option value="task">Focus Task</option>
            </select>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">Start Time</label>
            <input
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-ink tabular-nums focus:border-accent focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-secondary">End Time</label>
            <input
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-ink tabular-nums focus:border-accent focus:outline-none"
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
          <input
            type="checkbox"
            checked={isLocked}
            onChange={(e) => setIsLocked(e.target.checked)}
            className="rounded border-border-strong text-accent focus:ring-accent"
          />
          <span>Pin block (preserve during auto-schedule regeneration)</span>
        </label>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink-secondary">Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-md border border-border bg-surface px-3 py-2 text-[13px] text-ink focus:border-accent focus:outline-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving}>
            {block ? "Update Block" : "Add Block"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
