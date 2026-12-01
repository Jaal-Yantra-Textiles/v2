---
title: "Lending material to a production run"
sidebar_label: "Lending Material to a Run"
sidebar_position: 2
---

# Lending material to a production run

Sometimes we send our own material to a partner for one job. Dye goes to the
painter, cloth goes to the tailor, a frame goes to the embroiderer. They use
some of it, and whatever is left should come back to us.

This guide shows how to do that from the production run page, so the stock is
right at every step and nobody has to remember the leftovers.

---

## The idea in one line

**Lend it, count it in, and when the run is done the system drafts the trip
home for whatever was not used.**

| Step | What you do | What happens to stock |
|---|---|---|
| 1. Lend | Fill in the "Lend material" form | Nothing moves yet |
| 2. It arrives | Click **Count in** | Moves to the partner, **set aside for this run** |
| 3. Run is done | Nothing, it is automatic | A **return is drafted** for what is left |
| 4. It comes home | Click **Count in** on the return | Moves back to where it came from |

Nothing ever moves on its own. Stock only moves when somebody counts it in.

---

## Where to find it

Open any **production run**. Scroll to the section called **Material on loan**,
just under **Goods movement**.

- **Goods movement** is what the run *made*, going out.
- **Material on loan** is what the run *uses*, coming in and going back.

---

## 1. Lend the material

In **Material on loan**, open the **⋯** menu and choose
**Lend material to this run**.

![The Lend material form](/img/guides/material-loan/01-lend-drawer.png)

| Field | What to put |
|---|---|
| **Material** | Search for the item, for example the dye |
| **From** | Where it is now. Only places that hold it are listed, with how many are free |
| **To** | Where the run uses it. It starts on this run's partner when they have a warehouse |
| **Quantity** | How much you are sending |
| **Bring the leftover back** | Leave it on if the rest should come home |

Click **Lend material**. The loan shows as **on the way**.

![A loan on its way](/img/guides/material-loan/02-on-the-way.png)

:::info Nothing has moved yet
While it is on the way, the stock is still counted where it came from. That is
on purpose. Material on a van should not disappear from the books.
:::

---

## 2. Count it in when it arrives

When the partner has it, open the loan's **⋯** menu and choose
**Count in at (partner)**. Put the quantity they actually received.

![Counting it in](/img/guides/material-loan/03-count-in.png)

Now the stock is at the partner, and it is **set aside for this run**. It shows
as reserved, so it is not used for anything else.

---

## 3. When the run is done, the return is drafted for you

When the run is **finished** or **cancelled**, the system works out what is
left:

> received 10, used 6, so **4 left**

and drafts a return for those 4, from the partner back to where it came from.
It shows under the loan.

![A drafted return under its loan](/img/guides/material-loan/04-return-drafted.png)

- Nothing moves when the return is drafted.
- Nobody gets a message.
- If more use is recorded later, the return shrinks to match.
- If the run was cancelled, the whole amount is drafted back.

---

## 4. Count the return in when it comes home

When the leftover is back, open the return's **⋯** menu and choose
**Count in at (home)**. The stock moves back.

The loan now tells the whole story: sent 10, used 6, returned 4.

---

## Cancelling

### A loan that is still on its way

Open the loan's **⋯** menu and choose **Cancel this loan**. Say why.

![Cancelling a loan on its way](/img/guides/material-loan/05-cancel-loan.png)

Nothing moves, because it was never counted in.

### A return the partner will keep

Open the return's **⋯** menu and choose **Cancel, partner keeps it**. Say why.

![Cancelling a return](/img/guides/material-loan/06-cancel-return.png)

The leftover stays with the partner, and the return is **not drafted again**.

### Something already counted in

You cannot cancel it, because the stock has already moved. To undo it, lend it
back the other way with a new loan.

---

## Good to know

- **Only this loan counts.** If the partner already had some of the same
  material, it is never sent back by mistake.
- **The partner is never messaged** by any of these steps.
- **Through the assistant:** the same actions are available as admin tools
  (`create_material_transfer`, `list_material_transfers`,
  `receive_material_transfer`, `cancel_material_transfer`).

Related: [Receiving material, and moving it once it is here](./receiving-and-moving-material.md)
