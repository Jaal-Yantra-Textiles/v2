import { MedusaService } from "@medusajs/framework/utils";
import Task from "./models/task";
import TaskTemplate, { TaskCategory } from "./models/tasktemplate";
import { TaskDependency } from "./models/task-dependency";

class TaskService extends MedusaService({
    Task,
    TaskTemplate,
    TaskCategory,
    TaskDependency
}) {
    constructor() {
        super(...arguments);
    }

    async createTaskWithTemplates(data: any) {
        
        const { template_ids, parent_task_id, dependency_type, ...taskData } = data;
         
        // Set default dates
        const now = new Date()
        taskData.start_date = taskData.start_date || now
        taskData.end_date = taskData.end_date || new Date(now.getTime() + (7 * 24 * 60 * 60 * 1000))

        // The caller's order is the order the work is done in. The database returns
        // rows in no order, and only 15 of them unless told otherwise.
        const rows = await this.listTaskTemplates({id: template_ids}, {take: null as any});
        const wanted = (Array.isArray(template_ids) ? template_ids : [template_ids]).map(String);
        const templates = [...rows].sort((a, b) => wanted.indexOf(a.id) - wanted.indexOf(b.id));
            
        // Create task data for each template
        const tasksToCreate = templates.map((template, index) => {
            const taskToCreate = {
                ...taskData,
                title: template.name,
                description: template.description || taskData.description,
                priority: template.priority || taskData.priority,
                eventable: template.eventable ?? taskData.eventable,
                notifiable: template.notifiable ?? taskData.notifiable,
                // Inherit cost from template
                estimated_cost: (template as any).estimated_cost ?? taskData.estimated_cost ?? null,
                cost_currency: (template as any).cost_currency ?? taskData.cost_currency ?? null,
                // Who completes it — the template decides, never the caller.
                done_by: (template as any).done_by ?? "partner",
                parent_task_id: parent_task_id,
                dependency_type: dependency_type,
                start_date: taskData.start_date,
                end_date: taskData.end_date,
                metadata: {
                    ...(template.metadata || {}),
                    // The partner apps sort a task's subtasks by this.
                    ...(parent_task_id ? { order: index + 1 } : {}),
                    ...(taskData.metadata || {}),
                    template_id: template.id,
                    template_name: template.name
                }
            };
            
            return taskToCreate;
        });
        
        
        // Create all tasks in a single call
        const createdTasks = await this.createTasks(tasksToCreate);
        
        return createdTasks;
    }
}

export default TaskService;