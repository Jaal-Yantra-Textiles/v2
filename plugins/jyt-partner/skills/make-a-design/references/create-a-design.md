# Make a new design, from the idea to what it costs

The partner has an idea or photos and wants it as a design with sizes, colours, materials and a cost. For getting it made by others afterwards, follow get_a_design_made.

## Before you start

- Ask what it is, what it is made of, the sizes and the colours. Leave out what the partner does not know yet. Never make up a measurement.
- Photos must be uploaded in the partner app first (Media). This connection cannot upload a file.
- Nobody is messaged by this recipe. The design stays the partner's own.

## Steps

1. `list_designs`: Check the partner has not already made this design.
   - Needs: Words from the design's name.
   - Send: `q`
2. `create_design`: Save the design with everything known so far.
   - Needs: A name, and what it is (stole, saree, kurta). Each size with its measurements, and each colour, if the partner knows them.
   - Send: `name`, `description`, `product_type`, `size_sets`, `colors`, `designer_notes`
   - Use next: `design.id` is the designId in every step below.
   - If refused: Read which field it names, ask the partner for that one thing, and send it again.
3. `list_media`: Find the partner's uploaded photos.
   - Only if: The partner has photos.
   - Send: `q`, `file_type`
   - Use next: The id of each file is the `id` for attach_media.
4. `attach_media`: Put one photo on the design. Repeat for each. Mark one as the main picture.
   - Only if: The partner has photos.
   - Needs: target_type is 'design' and target_id is the design id.
   - Send: `id`, `target_type`, `target_id`, `is_thumbnail`
5. `list_raw_materials`: Look for each material by name.
   - Needs: What it is made of.
   - Send: `q`
   - Use next: The inventory item id is `inventory_item_id` in the next step.
6. `add_design_material`: Put one material on the design with the amount ONE piece needs. Repeat for each. If it is not in the list, send it as a new `material` instead.
   - Needs: The amount for one piece, in the material's own unit. For a new material: its name, unit and what the partner pays for it.
   - Send: `designId`, `inventory_item_id`, `material`, `planned_quantity`
   - If refused: A material that belongs to someone else is refused. Add it as a new material the partner holds.
7. `recalculate_design_cost`: Work out what one piece costs.
   - Needs: What the work costs for one piece, if the partner knows it.
   - Send: `designId`, `production_cost`
8. `get_design_cost`: Read the cost back: material, work and the total. An empty cost means a material has no checked price yet. Say so, and never read it as free.
   - Send: `designId`
9. `get_design`: Read the whole design back to the partner: sizes, colours, photos.
   - Send: `designId`

## Done when

get_design shows the name, sizes, colours and photos the partner gave, and they have seen the cost. To have it made, go on with get_a_design_made.
