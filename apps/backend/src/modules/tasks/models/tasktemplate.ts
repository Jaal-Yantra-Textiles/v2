import { model } from "@medusajs/framework/utils";

const TaskCategory = model.define("task_category", {
    id: model.id().primaryKey(),
    name: model.text().searchable().translatable(),
    description: model.text().translatable().nullable(),
    metadata: model.json().nullable(),
});

const TaskTemplate = model.define("task_template", {
    id: model.id().primaryKey(),
    name: model.text().searchable().translatable(),
    description: model.text().translatable(),
    
    category: model.belongsTo(() => TaskCategory).nullable(),
    estimated_duration: model.number().nullable(), // in minutes
    
    priority: model.enum(['low', 'medium', 'high'])
        .default('medium'),
    
    required_fields: model.json().nullable(), // Array of required field configurations

    // Default cost for this type of work
    estimated_cost: model.float().nullable(),
    cost_currency: model.text().nullable(),
    
    eventable: model.boolean().default(false),
    notifiable: model.boolean().default(false),
    message_template: model.text().translatable().nullable(),

    /**
     * Who owns this template. NULL = JYT's own (global), seen by every partner
     * and the only ones admin dispatch resolves by name. A partner id = that
     * partner's own steps: they see and edit them, no other partner does.
     */
    owner_partner_id: model.text().nullable(),

    /** Who completes tasks made from it: the partner, or JYT staff. Copied onto each task. */
    done_by: model.enum(["partner", "jyt"]).default("partner"),

    metadata: model.json().nullable(),
}).indexes([
    {
        name: "IDX_task_template_owner_partner_id",
        on: ["owner_partner_id"],
        where: "deleted_at IS NULL",
    },
]);

export { TaskCategory };
export default TaskTemplate;
