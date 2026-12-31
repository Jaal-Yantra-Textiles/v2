package com.jyt.partner.ui

import kotlin.math.max

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.moneyCode
import com.jyt.partner.models.DesignInventoryItem
import com.jyt.partner.models.SplitPlan
import com.jyt.partner.models.CompletionSplit
import com.jyt.partner.models.ProductionRun
import com.jyt.partner.models.RunMaterialOptions
import com.jyt.partner.models.RunTask
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlin.math.round

// The partner's next action on a run, ported from the web
// (apps/partner-ui/src/lib/run-phase.ts::getRunNextAction). Status keys
// the button, not the phase — an action that looks available and then
// fails is worse than one never offered.

enum class RunAction(val label: String) {
    ACCEPT("Accept this run"),
    START("Start production"),
    FINISH("Mark finished"),
    COMPLETE("Complete the run");

    fun hint(isSample: Boolean): String = when (this) {
        ACCEPT -> "Review the details and confirm you'll handle this work."
        START -> "Mark it started when you begin, so timelines stay accurate."
        FINISH -> if (isSample)
            "Log the materials you used as you go — this sets the design's cost estimate. Mark finished when done."
        else
            "Once finished, our team reviews the work before final completion."
        COMPLETE -> if (isSample)
            "Log final material usage and your cost estimate. This drives pricing — be thorough."
        else
            "Log any remaining material usage and your production cost to finalise."
    }
}

/** Mirrors getRunNextAction: which single action the partner owes, if any. */
fun nextRunAction(run: ProductionRun): RunAction? {
    val status = run.status ?: ""
    if (status == "cancelled" || status == "completed") return null
    // #2767 — a producer's run of a maker estimate follows the maker's run;
    // the server refuses every action on it (the web hides them too).
    if (run.estimateJob != null) return null
    if (status == "sent_to_partner") return RunAction.ACCEPT
    if (status == "in_progress") {
        if (run.startedAt == null) return RunAction.START
        if (run.finishedAt == null) return RunAction.FINISH
        return RunAction.COMPLETE
    }
    return null
}

/** The rejection-reason vocabulary, verbatim from the web form. */
enum class RejectionReason(val raw: String, val label: String) {
    STITCHING_DEFECT("stitching_defect", "Stitching defect"),
    FABRIC_FLAW("fabric_flaw", "Fabric flaw"),
    COLOR_MISMATCH("color_mismatch", "Color mismatch"),
    SIZING_ERROR("sizing_error", "Sizing error"),
    PRINT_DEFECT("print_defect", "Print defect"),
    MATERIAL_DAMAGE("material_damage", "Material damage"),
    QUALITY_BELOW_STANDARD("quality_below_standard", "Quality below standard"),
    OTHER("other", "Other");
}

enum class CostType(val raw: String, val label: String) {
    PER_UNIT("per_unit", "Per piece"),
    TOTAL("total", "Total");
}

/** What a cost works out to, stated against the ORDERED quantity — that is
 *  the payout's multiplier (runPayableAmount), so a preview against the
 *  produced figure would show a total the payment never matches. Mirrors
 *  the web complete-run form. */
internal data class CostPreview(val total: Double, val perPiece: Double, val units: Double)

internal fun costPreview(cost: Double, type: CostType, orderedQuantity: Double): CostPreview {
    val units = if (orderedQuantity > 0) orderedQuantity else 1.0
    fun cents(v: Double) = round(v * 100) / 100
    return when (type) {
        CostType.PER_UNIT -> CostPreview(total = cents(cost * units), perPiece = cost, units = units)
        CostType.TOTAL -> CostPreview(total = cost, perPiece = cents(cost / units), units = units)
    }
}

/** Finish sheet — the FinishRunForm essentials: pending-tasks ack + notes. */
@Composable
fun FinishRunSheet(
    pendingTasks: List<RunTask>,
    isSample: Boolean,
    onConfirm: (String?) -> Unit,
    onDismiss: () -> Unit,
    title: String = "Mark as Finished",
) {
    var notes by rememberSaveable { mutableStateOf("") }
    var acknowledged by rememberSaveable { mutableStateOf(false) }
    val hasPending = pendingTasks.isNotEmpty()

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    "The design will move to Technical Review for admin to inspect.",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (isSample) {
                    Text(
                        "For sample runs, material usage data is needed for cost estimation. Consider logging materials before finishing.",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (hasPending) {
                    Text("${pendingTasks.size} task(s) still pending", fontWeight = FontWeight.SemiBold)
                    pendingTasks.forEach { task ->
                        Text(
                            task.title ?: "Task",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Switch(checked = acknowledged, onCheckedChange = { acknowledged = it })
                        Text(
                            "I confirm these tasks are completed or not needed",
                            fontSize = 12.sp,
                            modifier = Modifier.padding(start = 8.dp),
                        )
                    }
                }
                JytTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text("Notes (optional)") },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            JytTextButton(
                onClick = {
                    onConfirm(notes.takeIf { it.isNotBlank() })
                    onDismiss()
                },
                enabled = !hasPending || acknowledged,
            ) { Text("Confirm") }
        },
        dismissButton = { JytTextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

/** The Complete sheet — the CompleteRunForm essentials, including the backend's
 *  shortfall gate (#1271): produced + rejected must cover the order unless
 *  the shortfall is claimed AND explained.
 *
 *  The sheet stays open until [onSubmit] returns: a failure (it throws)
 *  keeps everything typed and shows the error inside the sheet.
 *
 *  Material rows live in saveable maps keyed by item id (not a remembered
 *  object list) so a rotation — or the parent screen reloading while the
 *  sheet is open — doesn't wipe what the partner has ticked and typed. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CompleteRunSheet(
    /** The run's ORDERED quantity — the payout multiplier. */
    orderedQuantity: Double,
    /** What to offer — the run's allotment when it has one, else the design's
     *  BOM. Build it with [RunMaterials.optionsFor]; never pass the BOM alone,
     *  or an allotted run offers items the backend will refuse. */
    materials: RunMaterialOptions,
    /** The run being completed — its snapshot says which sizes/colours it is for (#2271). */
    run: ProductionRun?,
    /** Sends the completion; throws on failure. The sheet closes only on success. */
    onSubmit: suspend (PartnerApi.CompleteRunBody) -> Unit,
    onDismiss: () -> Unit,
    title: String = "Complete the run",
) {
    val ordered = max(orderedQuantity, 0.0)
    // Null when nobody said which: the amounts then show without a symbol.
    val currency = run?.moneyCode
    val materialItems = materials.items
    var producedQty by rememberSaveable { mutableStateOf(ordered.toLong().toString()) }
    var rejectedQty by rememberSaveable { mutableStateOf("") }
    var rejectionReason by rememberSaveable { mutableStateOf<RejectionReason?>(null) }
    var rejectionNotes by rememberSaveable { mutableStateOf("") }
    var costText by rememberSaveable { mutableStateOf("") }
    var costType by rememberSaveable { mutableStateOf<CostType?>(null) }
    var submitting by remember { mutableStateOf(false) }
    var submitError by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    var reasonMenuOpen by remember { mutableStateOf(false) }
    var notes by rememberSaveable { mutableStateOf("") }
    var shortfallExplanation by rememberSaveable { mutableStateOf("") }

    // #2271 — which sizes/colours were made, when the run is for several.
    val axes = remember(run?.id) { CompletionSplit.axes(run) }
    var splitMap by rememberSaveable(run?.id) {
        mutableStateOf(CompletionSplit.initial(run, axes, ordered))
    }

    // Keyed by the material id list, so the same BOM after a reload (same
    // ids, new object identities) restores the typed state.
    val materialIds = materialItems.map { it.id }
    var usedMap by rememberSaveable(materialIds) { mutableStateOf(materialItems.associate { it.id to false }) }
    var qtyMap by rememberSaveable(materialIds) { mutableStateOf(mapOf<String, String>()) }
    var costMap by rememberSaveable(materialIds) { mutableStateOf(mapOf<String, String>()) }

    fun qtyOf(id: String): Double? =
        qtyMap[id]?.trim()?.toDoubleOrNull()?.takeIf { it > 0 }

    fun costOf(id: String): Double? =
        costMap[id]?.trim()?.toDoubleOrNull()?.takeIf { it > 0 }

    val produced = producedQty.toIntOrNull() ?: 0
    val rejected = rejectedQty.toIntOrNull() ?: 0
    val cost = costText.trim().toDoubleOrNull()?.takeIf { it > 0 }

    // produced + rejected must cover the order unless explained (#1271).
    val shortfall = ordered > 0 && produced + rejected < ordered

    // The split must add up to the GOOD pieces — produced is the good output.
    val split = CompletionSplit.plan(axes, splitMap, produced.toDouble())
    val splitOk = split !is SplitPlan.Needed || split.ok

    val consumptions: List<PartnerApi.ConsumptionEntry>? =
        materialItems.mapNotNull { item ->
            if (usedMap[item.id] != true) return@mapNotNull null
            val qty = qtyOf(item.id) ?: return@mapNotNull null
            PartnerApi.ConsumptionEntry(
                inventoryItemId = item.id,
                quantity = qty,
                // The form asks what THIS RUN consumed, so the number is a total.
                quantityBasis = "total",
                unitCost = costOf(item.id),
                unitOfMeasure = item.unitOfMeasure,
                consumptionType = "production",
            )
        }.takeIf { it.isNotEmpty() }

    val canSubmit = !submitting && produced >= 0 && rejected >= 0 &&
        (rejected <= 0 || rejectionReason != null) &&
        (cost == null || costType != null) &&
        (!shortfall || shortfallExplanation.isNotBlank()) &&
        splitOk

    fun submitRun() {
        var combinedNotes = notes.trim()
        if (shortfall) {
            val explanation = "Shortfall explanation: ${shortfallExplanation.trim()}"
            combinedNotes = if (combinedNotes.isEmpty()) explanation
            else "$combinedNotes\n$explanation"
        }
        val body =
            PartnerApi.CompleteRunBody(
                producedQuantity = produced,
                rejectedQuantity = if (rejected > 0) rejected else null,
                rejectionReason = rejectionReason?.raw,
                rejectionNotes = rejectionNotes.takeIf { it.isNotBlank() },
                partnerCostEstimate = cost,
                costType = costType?.raw,
                allowShortfall = if (shortfall) true else null,
                notes = combinedNotes.takeIf { it.isNotBlank() },
                consumptions = consumptions,
                producedOutput = (split as? SplitPlan.Needed)?.lines,
            )
        submitting = true
        submitError = null
        scope.launch {
            val failure = try {
                onSubmit(body)
                null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                e.message ?: "Couldn't complete the run. Please try again."
            }
            submitting = false
            if (failure == null) onDismiss() else submitError = failure
        }
    }

    // A full-height bottom sheet, not an AlertDialog: once materials are
    // ticked the form is taller than a phone screen, and the dialog neither
    // scrolled nor moved above the keyboard, so the quantity and price boxes
    // were cut off or covered.
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    ModalBottomSheet(
        onDismissRequest = { if (!submitting) onDismiss() },
        sheetState = sheetState,
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp)
                .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(title, fontWeight = FontWeight.SemiBold, fontSize = 18.sp)
            Text("Ordered: ${formatQuantity(ordered)}", fontSize = 13.sp)
            JytTextField(
                value = producedQty,
                onValueChange = { producedQty = it.filter { c -> c.isDigit() } },
                label = { Text("Good pieces produced") },
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            JytTextField(
                value = rejectedQty,
                onValueChange = { rejectedQty = it.filter { c -> c.isDigit() } },
                label = { Text("Rejected") },
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            if (rejected > 0) {
                ExposedDropdownMenuBox(
                    expanded = reasonMenuOpen,
                    onExpandedChange = { reasonMenuOpen = it },
                ) {
                    OutlinedTextField(
                        value = rejectionReason?.label ?: "",
                        onValueChange = {},
                        readOnly = true,
                        label = { Text("Rejection reason") },
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(reasonMenuOpen) },
                        modifier = Modifier.menuAnchor().fillMaxWidth(),
                        colors = jytTextFieldColors(),
                    )
                    ExposedDropdownMenu(expanded = reasonMenuOpen, onDismissRequest = { reasonMenuOpen = false }) {
                        RejectionReason.entries.forEach { reason ->
                            DropdownMenuItem(
                                text = { Text(reason.label) },
                                onClick = {
                                    rejectionReason = reason
                                    reasonMenuOpen = false
                                },
                            )
                        }
                    }
                }
                JytTextField(
                    value = rejectionNotes,
                    onValueChange = { rejectionNotes = it },
                    label = { Text("Rejection notes") },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (split is SplitPlan.Needed) {
                Text("Which sizes and colours", fontWeight = FontWeight.SemiBold)
                Text(
                    "This run is for several sizes or colours. Say how many good pieces of each were made, so stock gets the right ones.",
                    fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                CompletionSplit.combos(axes).forEach { combo ->
                    JytTextField(
                        value = splitMap[combo.key] ?: "",
                        onValueChange = { text ->
                            splitMap = splitMap + (combo.key to text.filter { c -> c.isDigit() })
                        },
                        label = { Text(combo.label.ifEmpty { "Pieces" }) },
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                Text(
                    "Adds up to ${CompletionSplit.formatQty(split.total)} of $produced good pieces",
                    fontSize = 12.sp,
                    color = if (split.ok) MaterialTheme.colorScheme.onSurfaceVariant
                    else MaterialTheme.colorScheme.error,
                )
            }
            if (materialItems.isNotEmpty()) {
                Text("Materials used", fontWeight = FontWeight.SemiBold)
                Text(
                    if (materials.constrained) {
                        "The materials allotted to this run. Log what it actually consumed — it drives the cost rollup."
                    } else {
                        "The design's bill of materials. Log what this run actually consumed — it drives the cost rollup."
                    },
                    fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                materialItems.forEach { item ->
                    MaterialUsedRow(
                        item = item,
                        used = usedMap[item.id] == true,
                        onUsedChange = { checked -> usedMap = usedMap + (item.id to checked) },
                        qty = qtyMap[item.id] ?: "",
                        onQtyChange = { text -> qtyMap = qtyMap + (item.id to decimalOnly(text)) },
                        unitCost = costMap[item.id] ?: "",
                        onUnitCostChange = { text -> costMap = costMap + (item.id to decimalOnly(text)) },
                        currency = currency,
                        note = materials.notes[item.id],
                    )
                }
            }
            if (shortfall) {
                Text(
                    "Produced + rejected is less than ordered. Explain the shortfall — the completion will be recorded with it.",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.error,
                )
                JytTextField(
                    value = shortfallExplanation,
                    onValueChange = { shortfallExplanation = it },
                    label = { Text("Why the shortfall?") },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Text("Your cost", fontWeight = FontWeight.SemiBold)
            JytTextField(
                value = costText,
                onValueChange = { costText = it.filter { c -> c.isDigit() || c == '.' } },
                label = { Text(currency?.let { "Amount ($it)" } ?: "Amount") },
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Decimal),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            // An explicit, visible choice — the per-piece rate was once
            // billed as a total because the type hid behind a menu.
            SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                CostType.entries.forEachIndexed { index, type ->
                    SegmentedButton(
                        selected = costType == type,
                        onClick = { costType = type },
                        shape = SegmentedButtonDefaults.itemShape(index, CostType.entries.size),
                    ) { Text(type.label) }
                }
            }
            val type = costType
            if (cost != null && type != null) {
                val preview = costPreview(cost, type, ordered)
                val units = formatQuantity(preview.units)
                Text(
                    when (type) {
                        CostType.PER_UNIT ->
                            "${formatCurrency(cost, currency)} × $units ordered = " +
                                "${formatCurrency(preview.total, currency)} total"
                        CostType.TOTAL ->
                            "${formatCurrency(preview.total, currency)} total · " +
                                "${formatCurrency(preview.perPiece, currency)} per piece of $units"
                    },
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else if (cost != null) {
                Text(
                    "Is that per piece, or for all ${formatQuantity(if (ordered > 0) ordered else 1.0)}? " +
                        "The two are paid very differently.",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.error,
                )
            }
            JytTextField(
                value = notes,
                onValueChange = { notes = it },
                label = { Text("Notes (optional)") },
                modifier = Modifier.fillMaxWidth(),
            )
            submitError?.let {
                Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.error)
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                JytSecondaryButton(
                    onClick = onDismiss,
                    enabled = !submitting,
                    modifier = Modifier.weight(1f),
                ) { Text("Cancel") }
                JytPrimaryButton(
                    onClick = { submitRun() },
                    enabled = canSubmit,
                    modifier = Modifier.weight(1f),
                ) {
                    if (submitting) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    else Text("Submit")
                }
            }
        }
    }
}

/** Digits and one decimal point — a quantity or a price, never a stray letter. */
internal fun decimalOnly(text: String): String {
    val kept = text.filter { it.isDigit() || it == '.' }
    val dot = kept.indexOf('.')
    return if (dot < 0) kept else kept.substring(0, dot + 1) + kept.substring(dot + 1).replace(".", "")
}

/** quantity × price, or null until both are real numbers. */
internal fun materialLineTotal(qty: String, unitCost: String): Double? {
    val q = qty.trim().toDoubleOrNull()?.takeIf { it > 0 } ?: return null
    val c = unitCost.trim().toDoubleOrNull()?.takeIf { it > 0 } ?: return null
    return round(q * c * 100) / 100
}

/**
 * One material on the completion form. Quantity and price sit side by side
 * at full width (they used to stack, indented 32dp, inside a narrow dialog),
 * with the line total underneath so the partner can check what they typed.
 */
@Composable
private fun MaterialUsedRow(
    item: DesignInventoryItem,
    used: Boolean,
    onUsedChange: (Boolean) -> Unit,
    qty: String,
    onQtyChange: (String) -> Unit,
    unitCost: String,
    onUnitCostChange: (String) -> Unit,
    currency: String?,
    /** The admin's allotment note for this material, if any. */
    note: String? = null,
) {
    val unit = item.unitOfMeasure?.takeIf { it.isNotBlank() } ?: "units"
    JytCard(modifier = Modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = used, onCheckedChange = onUsedChange)
                Text(item.displayName, modifier = Modifier.weight(1f))
            }
            if (!note.isNullOrBlank()) {
                Text(
                    note,
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (used) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    JytTextField(
                        value = qty,
                        onValueChange = onQtyChange,
                        label = { Text("Qty ($unit)") },
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                            keyboardType = KeyboardType.Decimal,
                            imeAction = ImeAction.Next,
                        ),
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                    JytTextField(
                        value = unitCost,
                        onValueChange = onUnitCostChange,
                        label = { Text("Price/$unit") },
                        prefix = currency?.let { { Text(currencySymbol(it)) } },
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                            keyboardType = KeyboardType.Decimal,
                            imeAction = ImeAction.Next,
                        ),
                        singleLine = true,
                        modifier = Modifier.weight(1f),
                    )
                }
                val total = materialLineTotal(qty, unitCost)
                Text(
                    if (total != null) "Total ${formatCurrency(total, currency)}"
                    else "Price is optional",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

private fun currencySymbol(currency: String): String = when (currency.uppercase()) {
    "INR" -> "₹"
    "EUR" -> "€"
    "USD" -> "$"
    "GBP" -> "£"
    else -> "$currency "
}
