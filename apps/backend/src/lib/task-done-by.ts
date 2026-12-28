/**
 * Founder 2026-12-28 — some steps are JYT's, not the maker's ("JYT Quality
 * Check"). Such a task carries `done_by: "jyt"` (copied from its template), and
 * only admin may tick it: every partner route that accepts, finishes or
 * completes a task refuses it, and no partner action completes it on the way
 * (finishing the parent task, completing the run).
 */
import { TASKS_MODULE } from "../modules/tasks"

export const JYT_TASK_REFUSAL = "This step is done by JYT staff; only JYT can update it"

export function isJytTask(task: { done_by?: string | null } | null | undefined): boolean {
  return task?.done_by === "jyt"
}

/** True when the task exists and is JYT's. A missing task is left to the route's own 404. */
export async function taskIsJyts(container: any, taskId: string): Promise<boolean> {
  const svc: any = container.resolve(TASKS_MODULE)
  const [task] = await svc.listTasks({ id: taskId }, { take: 1, select: ["id", "done_by"] })
  return isJytTask(task)
}
