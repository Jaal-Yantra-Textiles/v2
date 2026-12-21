package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.ui.unit.dp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.DropshipMakersResponse
import com.jyt.partner.models.DropshipRead
import com.jyt.partner.models.DropshipRules
import com.jyt.partner.models.DropshipState
import com.jyt.partner.models.PartnerException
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
fun DropshipSection(productId: String, metadata: JsonObject?) {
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
            if (on) Text(DropshipRules.payLine(s?.supplierPay), style = JytText.small, color = JytTheme.colors.fgSubtle)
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
