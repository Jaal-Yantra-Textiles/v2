package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.DropshipMakersResponse
import com.jyt.partner.models.DropshipRead
import com.jyt.partner.models.DropshipRules
import com.jyt.partner.models.DropshipState
import com.jyt.partner.models.HowItWillSell
import com.jyt.partner.models.MakerPay
import com.jyt.partner.models.MakerPayRule
import com.jyt.partner.models.PartnerException
import com.jyt.partner.models.VariantPrice
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

// Drop-ship (#2745) on the product edit screen: "Shipping" card. Mirrors
// partner-ui's "Ships from the maker" section and the iOS DropshipSection.

private fun refusal(e: Exception, fallback: String) = (e as? PartnerException)?.message?.ifBlank { null } ?: e.message ?: fallback

/** Shown only to a producer (or to anyone already on drop-ship) and only when
 *  the server has the route. Every write is read back before it is reported. */
@Composable
fun DropshipSection(productId: String, metadata: JsonObject?, examplePrice: VariantPrice? = null) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var routeExists by remember { mutableStateOf(false) }
    var state by remember { mutableStateOf<DropshipState?>(null) }
    var makers by remember { mutableStateOf<List<DropshipMakersResponse.Maker>>(emptyList()) }
    var producer by remember { mutableStateOf(false) }
    var loaded by remember { mutableStateOf(false) }
    var picking by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var chosen by remember { mutableStateOf<DropshipMakersResponse.Maker?>(null) }
    var confirmOff by remember { mutableStateOf(false) }
    var payOpen by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    /** Re-read the state; null when it could not be read. */
    suspend fun readState(): DropshipRead? = try {
        PartnerApi.get(context).dropshipState(productId)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }

    LaunchedEffect(productId) {
        val api = PartnerApi.get(context)
        when (val r = readState()) {
            is DropshipRead.State -> { routeExists = true; state = r.state }
            else -> routeExists = false
        }
        if (routeExists) {
            // Makers softly: a failure means "not a producer" (section may hide).
            try {
                val m = api.dropshipMakers()
                producer = m.producer == true
                makers = m.makers.orEmpty()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                producer = false
            }
        }
        loaded = true
    }

    if (!loaded || !DropshipRules.showSection(routeExists, state, producer)) return

    fun turnOn(m: DropshipMakersResponse.Maker) {
        val name = m.name ?: "the maker"
        scope.launch {
            busy = true; error = null; message = null
            try {
                val res = PartnerApi.get(context).enableDropship(productId, m.id)
                val back = (readState() as? DropshipRead.State)?.state
                state = back
                val lines = mutableListOf<String>()
                if (DropshipRules.isOn(back)) lines += "Now ships from ${back?.supplierName ?: name}"
                else error = "Saved, but reading it back shows it is not on. Open the product again to check."
                res.pickup?.error?.let { lines += "Courier pickup at ${res.pickup.name ?: name} is not registered yet: $it" }
                message = lines.joinToString("\n").ifEmpty { null }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = refusal(e, "Couldn't switch the shipping. Please try again.")
            } finally {
                busy = false
            }
        }
    }

    fun turnOff() {
        scope.launch {
            busy = true; error = null; message = null
            try {
                PartnerApi.get(context).disableDropship(productId)
                val back = readState() as? DropshipRead.State
                state = back?.state
                if (back != null && !DropshipRules.isOn(back.state)) message = "Ships from your own warehouse again"
                else error = "Saved, but reading it back shows the maker still ships it. Open the product again to check."
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = refusal(e, "Couldn't switch the shipping. Please try again.")
            } finally {
                busy = false
            }
        }
    }

    val on = DropshipRules.isOn(state)
    JytSectionHeading("Shipping")
    JytCard {
        Column(Modifier.padding(JytSpacing.md), verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
            JytBadge(if (on) "On" else "Off", if (on) JytBadgeColor.GREEN else JytBadgeColor.NEUTRAL)
            Text(DropshipRules.shipsFromLine(state), style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
            val s = state
            Text(if (on && s != null) DropshipRules.onDetail(s) else DropshipRules.OFF_DETAIL,
                style = JytText.small, color = JytTheme.colors.fgSubtle)
            if (on) {
                JytCard(onClick = if (busy) null else ({ error = null; message = null; payOpen = true })) {
                    JytListRow(
                        title = MakerPay.TITLE,
                        subtitle = MakerPay.describe(MakerPay.current(s?.supplierPay)),
                        trailing = { Text("Change", style = JytText.compactSmallPlus, color = JytTheme.colors.fgSubtle) },
                    )
                }
            }
            message?.let { Text(it, style = JytText.small, color = JytTheme.colors.fgBase) }
            error?.let { Text(it, style = JytText.small, color = JytTheme.colors.fgError) }
            if (busy) {
                CircularProgressIndicator(modifier = Modifier.padding(4.dp))
            } else if (on) {
                JytSecondaryButton(onClick = { confirmOff = true }, modifier = Modifier.fillMaxWidth()) {
                    Text("Ship from my warehouse instead")
                }
            } else if (producer) {
                JytSecondaryButton(onClick = { picking = true; query = "" }, modifier = Modifier.fillMaxWidth()) {
                    Text("Ship from a maker")
                }
            }
        }
    }

    if (picking) {
        val pre = DropshipRules.preselect(makers, metadata)
        val list = DropshipRules.filter(makers, query).sortedBy { if (it.id == pre) 0 else 1 }
        AlertDialog(
            onDismissRequest = { picking = false },
            title = { Text("Ship from a maker") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                    JytTextField(query, { query = it }, placeholder = { Text("Search by name, place or craft") },
                        singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (list.isEmpty()) {
                        Text("No makers found.", style = JytText.small, color = JytTheme.colors.fgSubtle)
                    }
                    LazyColumn(Modifier.heightIn(max = 360.dp)) {
                        items(list, key = { it.id }) { m ->
                            JytListRow(
                                title = (m.name ?: "Maker") + if (m.id == pre) "  ✓" else "",
                                subtitle = listOfNotNull(
                                    if (m.id == pre) "Added this product for you" else null,
                                    DropshipRules.place(m).ifEmpty { null },
                                    DropshipRules.recordLine(m),
                                ).joinToString(" · "),
                                onClick = { picking = false; chosen = m },
                            )
                            JytDivider()
                        }
                    }
                }
            },
            confirmButton = {
                pre?.let { id -> makers.firstOrNull { it.id == id } }?.let { m ->
                    JytTextButton(onClick = { picking = false; chosen = m }) { Text("Use ${m.name ?: "this maker"}") }
                }
            },
            dismissButton = { JytTextButton(onClick = { picking = false }) { Text("Cancel") } },
        )
    }

    chosen?.let { m ->
        AlertDialog(
            onDismissRequest = { chosen = null },
            title = { Text("Ship from ${m.name ?: "this maker"}?") },
            text = { Text(DropshipRules.confirmText(m.name ?: "The maker")) },
            confirmButton = { JytTextButton(onClick = { chosen = null; turnOn(m) }) { Text("Confirm") } },
            dismissButton = { JytTextButton(onClick = { chosen = null }) { Text("Cancel") } },
        )
    }

    val shown = state
    if (payOpen && shown != null) {
        MakerPaySheet(
            productId = productId,
            state = shown,
            examplePrice = examplePrice,
            onDismiss = { payOpen = false },
            // Only called once the server's own state holds the new rule.
            onSaved = { back -> state = back; payOpen = false; message = MakerPay.SAVED },
        )
    }

    if (confirmOff) {
        AlertDialog(
            onDismissRequest = { confirmOff = false },
            title = { Text("Ship from your warehouse?") },
            text = { Text("Checkout will quote the courier from your own warehouse again, and you ship the parcel.") },
            confirmButton = { JytTextButton(onClick = { confirmOff = false; turnOff() }) { Text("Confirm") } },
            dismissButton = { JytTextButton(onClick = { confirmOff = false }) { Text("Cancel") } },
        )
    }
}

/** Change what the maker is paid: the seller's cut (15–20%) or a fixed rupee
 *  price per piece, with a worked example in the product's own price, a
 *  confirm step, a fresh read before the save and a read-back after it. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MakerPaySheet(
    productId: String,
    state: DropshipState,
    examplePrice: VariantPrice?,
    onDismiss: () -> Unit,
    onSaved: (DropshipState?) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val current = remember(state) { MakerPay.current(state.supplierPay) }
    var fixed by remember { mutableStateOf(current is MakerPayRule.Fixed) }
    var cutText by remember {
        mutableStateOf(HowItWillSell.plain((current as? MakerPayRule.Cut)?.percent ?: MakerPay.DEFAULT_CUT.toDouble()))
    }
    var amountText by remember { mutableStateOf((current as? MakerPayRule.Fixed)?.let { HowItWillSell.plain(it.amount) }.orEmpty()) }
    var confirming by remember { mutableStateOf<MakerPayRule?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val maker = state.supplierName ?: "The maker"

    fun save(rule: MakerPayRule) {
        scope.launch {
            busy = true; error = null
            try {
                val api = PartnerApi.get(context)
                // Read fresh: the product may have changed since the sheet opened.
                val fresh = (api.dropshipState(productId) as? DropshipRead.State)?.state
                val stale = MakerPay.freshProblem(state.supplierPartnerId, fresh)
                val supplierId = fresh?.supplierPartnerId
                if (stale != null || supplierId == null) {
                    error = stale ?: "Couldn't read the product. Nothing was saved."
                    return@launch
                }
                api.saveMakerPay(productId, supplierId, rule)
                // Success is the server's own state, never the 200.
                val back = try {
                    api.dropshipState(productId) as? DropshipRead.State
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    null
                }
                if (back == null) {
                    error = "Sent, but the app couldn't read it back to check. Open the product again to see the maker's pay."
                    return@launch
                }
                val problem = MakerPay.readBackProblem(rule, back.state)
                if (problem == null) onSaved(back.state) else error = problem
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // The server's own words when it refuses.
                error = refusal(e, "Couldn't save the maker's pay. Please try again.")
            } finally {
                busy = false
            }
        }
    }

    ModalBottomSheet(
        onDismissRequest = { if (!busy) onDismiss() },
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(
            Modifier
                .navigationBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = JytSpacing.lg, vertical = JytSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(JytSpacing.md),
        ) {
            Text(MakerPay.TITLE, style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
            val modes = listOf(MakerPay.MODE_CUT, MakerPay.MODE_FIXED)
            SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                modes.forEachIndexed { index, label ->
                    SegmentedButton(
                        selected = fixed == (index == 1),
                        onClick = { fixed = index == 1; error = null },
                        enabled = !busy,
                        shape = SegmentedButtonDefaults.itemShape(index, modes.size),
                    ) { Text(label, style = JytText.xsmall) }
                }
            }
            if (fixed) {
                JytTextField(
                    amountText, { amountText = it; error = null },
                    label = { Text(MakerPay.FIXED_PLACEHOLDER) },
                    enabled = !busy, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
            } else {
                JytTextField(
                    cutText, { cutText = it; error = null },
                    label = { Text("Your cut, ${MakerPay.CUT_MIN}–${MakerPay.CUT_MAX}%") },
                    suffix = { Text("%") },
                    enabled = !busy, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            val read = MakerPay.read(fixed, cutText, amountText)
            when (read) {
                is MakerPay.Read.Bad -> Text(read.message, style = JytText.small, color = JytTheme.colors.fgError)
                is MakerPay.Read.Ok -> {
                    Text("${MakerPay.describe(read.rule)} ${MakerPay.PAID_WHEN}", style = JytText.small, color = JytTheme.colors.fgSubtle)
                    Text(
                        MakerPay.example(read.rule, examplePrice?.amount, examplePrice?.currencyCode)
                            ?: "Give a variant a price to see an example here.",
                        style = JytText.small, color = JytTheme.colors.fgBase,
                    )
                }
            }
            error?.let { Text(it, style = JytText.small, color = JytTheme.colors.fgError) }
            val rule = (read as? MakerPay.Read.Ok)?.rule
            JytPrimaryButton(
                onClick = { confirming = rule },
                enabled = !busy && rule != null && !MakerPay.same(rule, current),
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (busy) CircularProgressIndicator(modifier = Modifier.padding(2.dp), strokeWidth = 2.dp)
                else Text(MakerPay.SAVE)
            }
            JytTextButton(onClick = onDismiss, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("Cancel") }
        }
    }

    confirming?.let { rule ->
        AlertDialog(
            onDismissRequest = { confirming = null },
            title = { Text(MakerPay.CONFIRM_TITLE) },
            text = { Text(MakerPay.confirmText(maker, rule)) },
            confirmButton = { JytTextButton(onClick = { confirming = null; save(rule) }) { Text("Confirm") } },
            dismissButton = { JytTextButton(onClick = { confirming = null }) { Text("Cancel") } },
        )
    }
}
