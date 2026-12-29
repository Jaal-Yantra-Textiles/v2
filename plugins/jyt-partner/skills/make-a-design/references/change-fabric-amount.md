# Change how much JYT fabric is set aside for a design

The partner set aside JYT fabric for a design and the amount is wrong.

## Before you start

- An amount cannot be edited. The line is taken back and the fabric is set aside again with the right amount.
- Taking a line back is refused once the fabric has been cut or the line is closed.

## Steps

1. `list_design_jyt_materials`: Find the fabric line, its amount, its status and whether it is paid.
   - Needs: The design id.
2. `take_back_jyt_material`: Remove the line with the wrong amount and release the fabric.
   - Needs: The fabric line id.
   - Ask first: Show the fabric line that will be removed. Say that the fabric is released, and that if it was paid the amount is credited on the bill.
3. `attach_jyt_material`: Set the same fabric aside again with the right amount.
   - Needs: The fabric id and the new amount, in the fabric's own unit. It must be at least the fabric's smallest amount and not more than is free.
   - Ask first: Show the fabric, the new amount and the price. Say that this holds the fabric again and opens a bill to pay, unless their account takes fabric on account.
4. `list_design_jyt_materials`: Read it back and check the new amount and the bill.

## Done when

list_design_jyt_materials shows one line for that fabric with the right amount.
