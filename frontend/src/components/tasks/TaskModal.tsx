import type { Task, TaskPayload } from "../../types";
import { Modal } from "../ui/Modal";
import { TaskForm } from "./TaskForm";

interface TaskModalProps {
  open: boolean;
  onClose: () => void;
  initialTask?: Task | null;
  allTasks: Task[];
  categories: string[];
  defaultDate?: string;
  onSave: (payload: TaskPayload, taskId?: string) => Promise<void>;
}

export function TaskModal({
  open,
  onClose,
  initialTask,
  allTasks,
  categories,
  defaultDate,
  onSave,
}: TaskModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialTask ? "Edit Task" : "New Task"}
      subtitle={
        initialTask
          ? "Updating details will automatically recalculate priority."
          : "Add task details and let Cadence compute priority and optimal timing."
      }
      maxWidthClass="max-w-xl"
    >
      <TaskForm
        initialTask={initialTask}
        allTasks={allTasks}
        categories={categories}
        defaultDate={defaultDate}
        submitLabel={initialTask ? "Save Changes" : "Create Task"}
        onCancel={onClose}
        onSubmit={async (payload) => {
          await onSave(payload, initialTask?.id);
          onClose();
        }}
      />
    </Modal>
  );
}
