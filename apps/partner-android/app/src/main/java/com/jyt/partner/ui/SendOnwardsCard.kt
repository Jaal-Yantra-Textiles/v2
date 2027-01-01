package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.CreateGoodsTransferBody
import com.jyt.partner.models.CreatedGoodsTransfer
import com.jyt.partner.models.GoodsTransfer
import com.jyt.partner.models.IndiaPostOffer
import com.jyt.partner.models.ParcelWords
import com.jyt.partner.models.RunSendTo
import com.jyt.partner.models.SendOnwards
import com.jyt.partner.models.carrierLabel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/** "No courier" in the courier choice. */
private const val NO_COURIER = ""

/**
 * "Send onwards" on a finished run: the goods go where JYT said (the run's
 * `send_to`, shown read-only), with a courier booked from here or the hop
 * recorded without one. With no destination set there is nothing to pick:
 * the card says to ask JYT. Below it, the hops made so far.
 */
@Composable
fun SendOnwardsCard(runId: String, sendTo: RunSendTo?) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val uriHandler = LocalUriHandler.current

    var transfers by remember { mutableStateOf<List<GoodsTransfer>?>(null) }
    var transfersFailed by remember { mutableStateOf(false) }
    // How India Post can collect for this run; null = not offered.
    var indiaPost by remember { mutableStateOf<IndiaPostOffer?>(null) }

    suspend fun loadTransfers() {
        try {
            val page = PartnerApi.get(context).runGoodsTransfersPage(runId)
            transfers = page.goodsTransfers
            indiaPost = page.indiaPost
            transfersFailed = false
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            transfersFailed = true
        }
    }
    LaunchedEffect(runId) { loadTransfers() }

    val hasDestination = SendOnwards.hasDestination(sendTo)
    val missing = SendOnwards.missingForCourier(sendTo)
    val canBook = SendOnwards.canBookCourier(sendTo)

    var carrierId by rememberSaveable { mutableStateOf(NO_COURIER) }
    var weightGramsText by rememberSaveable { mutableStateOf("") }
    var length by rememberSaveable { mutableStateOf("") }
    var breadth by rememberSaveable { mutableStateOf("") }
    var height by rememberSaveable { mutableStateOf("") }
    var submitting by remember { mutableStateOf(false) }
    var submitError by remember { mutableStateOf<String?>(null) }
    var created by remember { mutableStateOf<CreatedGoodsTransfer?>(null) }

    // A courier cannot be chosen while the address is incomplete.
    val carriers = SendOnwards.carriers(indiaPost, sendTo)
    val carrier = carrierId.takeIf { canBook && it != NO_COURIER && it in carriers }
    // India Post is not booked from here: the parcel is sent to JYT, who confirm it.
    val byIndiaPost = carrier == SendOnwards.INDIA_POST

    /** Digits and a single dot. */
    fun decimal(raw: String): String {
        val filtered = raw.filter { it.isDigit() || it == '.' }
        val dot = filtered.indexOf('.')
        return if (dot >= 0) filtered.take(dot + 1) + filtered.substring(dot + 1).replace(".", "")
        else filtered
    }

    fun positive(text: String): Double? = text.toDoubleOrNull()?.takeIf { it > 0 }

    val weightGrams = positive(weightGramsText)?.roundToInt()?.takeIf { it > 0 }
    val badWeight = weightGramsText.isNotBlank() && weightGrams == null
    val weightRequired = SendOnwards.needsWeight(carrier)
    val weightMissing = !SendOnwards.isParcelReady(carrier, weightGrams)
    val dimensions = CreateGoodsTransferBody.Dimensions(positive(length), positive(breadth), positive(height))
    val parcelReady = SendOnwards.isParcelReady(carrier, weightGrams, dimensions)

    SectionCard("Send onwards") {
        if (!hasDestination || sendTo == null) {
            Text("Ask JYT where to send this", fontWeight = FontWeight.Medium)
            Text(
                "JYT has not set a destination for this work yet. Once they do, you can book a courier or record the handover here.",
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        } else {
            Text("Send to", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(SendOnwards.destinationName(sendTo), fontWeight = FontWeight.Medium)
            SendOnwards.addressLines(sendTo).forEach { line ->
                Text(line, fontSize = 13.sp)
            }
            sendTo.phone?.trim()?.takeIf { it.isNotEmpty() }?.let {
                Text("Phone $it", fontSize = 13.sp)
            }
            Text(
                "Set by JYT. Ask JYT if this needs to change.",
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (missing.isNotEmpty()) {
                Text(
                    "A courier can't be booked until JYT completes this address (missing ${missing.joinToString(", ")}). You can still record the handover without a courier.",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.error,
                )
            }

            HorizontalDivider(Modifier.padding(vertical = 4.dp))

            val done = created
            if (done != null) {
                val awb = done.awb?.trim()?.takeIf { it.isNotEmpty() }
                Text(
                    when {
                        done.isWaitingForJyt -> "Sent. Waiting for JYT to confirm."
                        awb != null -> "Courier booked. Label the parcel with the AWB below."
                        done.carrier != null -> "Courier booked."
                        else -> "Recorded without a courier."
                    },
                    fontWeight = FontWeight.Medium,
                )
                if (done.isWaitingForJyt) {
                    Text(
                        ParcelWords.WAITING_NOTE,
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                done.carrier?.let { StatRow("Carrier", carrierLabel(it)) }
                awb?.let { StatRow("AWB", it) }
                done.labelUrl?.takeIf { it.startsWith("http") }?.let { url ->
                    JytSecondaryButton(
                        onClick = { runCatching { uriHandler.openUri(url) } },
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text("Open label") }
                }
                ParcelWords.safeLink(done.trackingUrl)?.let { url ->
                    JytSecondaryButton(
                        onClick = { runCatching { uriHandler.openUri(url) } },
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text("Track") }
                }
                JytTextButton(onClick = { created = null }) { Text("Send another parcel") }
            } else {
                Text("How it goes", fontWeight = FontWeight.SemiBold)
                Column {
                    (listOf(NO_COURIER) + carriers).forEach { option ->
                        val isCourier = option != NO_COURIER
                        val enabled = !submitting && (!isCourier || canBook)
                        val selected = (carrier ?: NO_COURIER) == option
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier
                                .fillMaxWidth()
                                .selectable(
                                    selected = selected,
                                    enabled = enabled,
                                    onClick = { carrierId = option },
                                )
                                .padding(vertical = 2.dp),
                        ) {
                            RadioButton(selected = selected, onClick = null, enabled = enabled)
                            Spacer(Modifier.width(8.dp))
                            Text(
                                when {
                                    option == SendOnwards.INDIA_POST -> carrierLabel(option)
                                    isCourier -> "Book courier: ${carrierLabel(option)}"
                                    else -> "Record without courier"
                                },
                                fontWeight = FontWeight.Medium,
                            )
                        }
                    }
                }

                if (byIndiaPost) {
                    listOf(
                        "JYT books this parcel with India Post. The tracking number shows here once it is booked. Keep the parcel packed.",
                        (indiaPost ?: IndiaPostOffer()).pickupHint,
                        "If it's your own parcel, the cost comes off your JYT balance when JYT confirms it.",
                    ).forEach {
                        Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }

                Text("Parcel", fontWeight = FontWeight.SemiBold)
                JytTextField(
                    value = weightGramsText,
                    onValueChange = { weightGramsText = decimal(it) },
                    label = { Text(if (weightRequired) "Weight (grams, needed for DTDC)" else "Weight (grams)") },
                    placeholder = { Text("500") },
                    isError = badWeight,
                    supportingText = when {
                        badWeight -> { { Text("Enter a weight above 0, e.g. 500") } }
                        weightMissing && !byIndiaPost -> { { Text("DTDC needs the parcel's weight") } }
                        else -> null
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(
                        Triple("Length", length) { v: String -> length = v },
                        Triple("Breadth", breadth) { v: String -> breadth = v },
                        Triple("Height", height) { v: String -> height = v },
                    ).forEach { (label, value, set) ->
                        JytTextField(
                            value = value,
                            onValueChange = { set(decimal(it)) },
                            label = { Text("$label (cm)", fontSize = 12.sp) },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }

                if (byIndiaPost) {
                    Text(
                        "India Post needs the weight and all three box sizes.",
                        fontSize = 12.sp,
                        color = if (parcelReady) MaterialTheme.colorScheme.onSurfaceVariant
                        else MaterialTheme.colorScheme.error,
                    )
                }

                submitError?.let {
                    Text(it, fontSize = 13.sp, color = MaterialTheme.colorScheme.error)
                }

                JytPrimaryButton(
                    enabled = !submitting && !badWeight && !weightMissing && parcelReady,
                    onClick = {
                        submitting = true
                        submitError = null
                        val l = positive(length)
                        val b = positive(breadth)
                        val h = positive(height)
                        val body = CreateGoodsTransferBody(
                            carrier = carrier,
                            weightGrams = weightGrams,
                            dimensionsCm = if (l != null || b != null || h != null) {
                                CreateGoodsTransferBody.Dimensions(l, b, h)
                            } else null,
                        )
                        scope.launch {
                            try {
                                created = PartnerApi.get(context).createRunGoodsTransfer(runId, body)
                                weightGramsText = ""
                                length = ""
                                breadth = ""
                                height = ""
                                loadTransfers()
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                // The server's own words (e.g. the pickup address is incomplete).
                                submitError = e.message
                                    ?: if (carrier != null) "Couldn't book the courier." else "Couldn't record this."
                                // A failed booking can still leave a recorded hop.
                                loadTransfers()
                            }
                            submitting = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    if (submitting) {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    } else {
                        Text(
                            when {
                                byIndiaPost -> "Send to JYT"
                                carrier != null -> "Book courier"
                                else -> "Record without courier"
                            }
                        )
                    }
                }
            }
        }

        // The hops so far, newest first.
        val hops = transfers
        if (!hops.isNullOrEmpty()) {
            HorizontalDivider(Modifier.padding(vertical = 4.dp))
            Text("Sent so far", fontWeight = FontWeight.SemiBold)
            hops.forEach { hop ->
                Column(Modifier.padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            listOfNotNull(
                                hop.quantity?.let { "${formatQuantity(it)} ×" },
                                SendOnwards.hopDestination(hop, sendTo),
                            ).joinToString(" "),
                            fontWeight = FontWeight.Medium,
                            modifier = Modifier.weight(1f),
                        )
                        StatusBadge(
                            SendOnwards.hopStatus(hop),
                            when {
                                hop.status == "delivered" -> BadgeTone.DONE
                                hop.status == "cancelled" || SendOnwards.isWaitingForJyt(hop) -> BadgeTone.MUTED
                                else -> BadgeTone.ACTIVE
                            },
                        )
                    }
                    SendOnwards.carrierLine(hop)?.let {
                        Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    SendOnwards.bookingNote(hop)?.let {
                        Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    SendOnwards.trackingLink(hop)?.let { url -> TrackLink(url) }
                }
            }
        } else if (transfersFailed) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "Couldn't load what was sent so far",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.error,
                )
                JytTextButton(
                    onClick = { scope.launch { loadTransfers() } },
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 4.dp),
                ) { Text("Retry", fontSize = 12.sp) }
            }
        }
    }
}

/** "Track": opens the courier's page. Only ever given an https link. */
@Composable
fun TrackLink(url: String) {
    val uriHandler = LocalUriHandler.current
    JytTextButton(
        onClick = { runCatching { uriHandler.openUri(url) } },
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 0.dp, vertical = 4.dp),
    ) { Text("Track", fontSize = 12.sp) }
}

/** One parcel: what it is, where it stands, its courier and number, and a
 *  link to follow it. */
@Composable
fun ParcelRow(
    title: String,
    caption: String?,
    status: String?,
    courierLine: String?,
    link: String?,
) {
    Column(Modifier.padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, fontWeight = FontWeight.Medium, modifier = Modifier.weight(1f))
            status?.takeIf { it.isNotEmpty() }?.let {
                Spacer(Modifier.width(8.dp))
                Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        caption?.takeIf { it.isNotEmpty() }?.let {
            Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        courierLine?.let {
            Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        link?.let { TrackLink(it) }
    }
}
