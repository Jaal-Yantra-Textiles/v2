package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SelectableDates
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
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
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.CreateShipmentBody
import com.jyt.partner.models.CreatedShipment
import com.jyt.partner.models.FALLBACK_SHIPMENT_CARRIERS
import com.jyt.partner.models.ShipmentCarrierOption
import com.jyt.partner.models.openBookingMessage
import com.jyt.partner.models.ShippingRate
import com.jyt.partner.models.carrierLabel
import com.jyt.partner.models.INDIA_POST_CREATE_HELPER
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

private const val DAY_MILLIS = 86_400_000L

/** The server caps a manual-booking note at 500 characters. */
private const val NOTES_MAX = 500

/** The chosen carrier's capabilities: the server's row, else the fallback's,
 *  else a bare API carrier with no rates or pickup. */
internal fun resolveCarrier(carriers: List<ShipmentCarrierOption>, id: String): ShipmentCarrierOption =
    carriers.firstOrNull { it.id == id }
        ?: FALLBACK_SHIPMENT_CARRIERS.firstOrNull { it.id == id }
        ?: ShipmentCarrierOption(id = id, label = carrierLabel(id), booking = "api")

/** "Oct 5, 2026" for a "2026-10-05" date; the raw text if it isn't one. */
internal fun formatYmd(raw: String): String =
    runCatching {
        LocalDate.parse(raw.take(10)).format(DateTimeFormatter.ofPattern("MMM d, yyyy", Locale.US))
    }.getOrDefault(raw)

/** Couriers cheapest first; the recommended one preselected (else the cheapest). */
internal fun sortRates(rates: List<ShippingRate>): List<ShippingRate> = rates.sortedBy { it.amount }

internal fun preselectedCourier(rates: List<ShippingRate>): String? =
    (rates.firstOrNull { it.isRecommended == true } ?: sortRates(rates).firstOrNull())?.courierId

/**
 * Book a carrier shipment for an inventory order — the web's
 * inventory-order-create-shipment drawer: carrier, parcel weight and size,
 * an optional courier picked from live quotes, and the pickup date. On
 * success it shows the AWB and calls [onCreated] so the order reloads.
 * Errors are the server's own message, shown as is (a common one: the
 * pickup address is missing a house/road number).
 *
 * The carriers come from the server (falling back to Shiprocket/Delhivery).
 * A manual carrier (India Post) books nothing here: the partner sends a
 * request with an optional note, the sheet calls [onBookingRequested] and
 * our team adds the AWB and label to the order later.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateShipmentSheet(
    orderId: String,
    onDismiss: () -> Unit,
    onCreated: () -> Unit,
    /** Called with the response's `booking_stage` ("booking" / "requested" / null). */
    onBookingRequested: (bookingStage: String?) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var carriers by remember { mutableStateOf(FALLBACK_SHIPMENT_CARRIERS) }
    // Set when the order already has an open booking: the sheet explains
    // instead of offering a second booking.
    var blockedBy by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(orderId) {
        try {
            val res = PartnerApi.get(context).inventoryOrderShipmentCarriers(orderId)
            res.openBooking?.let { blockedBy = res.openBookingMessage ?: openBookingMessage(it) }
            val fromServer = res.carriers
            if (fromServer.isNotEmpty()) carriers = fromServer
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Keep the fallback list — the two carriers that always worked.
        }
    }
    var carrierId by rememberSaveable { mutableStateOf("shiprocket") }
    val carrier = resolveCarrier(carriers, carrierId)
    var notes by rememberSaveable { mutableStateOf("") }
    var weightGramsText by rememberSaveable { mutableStateOf("") }
    var length by rememberSaveable { mutableStateOf("") }
    var breadth by rememberSaveable { mutableStateOf("") }
    var height by rememberSaveable { mutableStateOf("") }
    var declaredValueText by rememberSaveable { mutableStateOf("") }
    var ewayBill by rememberSaveable { mutableStateOf("") }
    val todayEpochDay = remember { LocalDate.now().toEpochDay() }
    // Optional pickup (web parity) — null lets the courier pick the earliest slot.
    var pickupEpochDay by rememberSaveable { mutableStateOf<Long?>(null) }
    var pickupTime by rememberSaveable { mutableStateOf("14:00") }
    var showDatePicker by remember { mutableStateOf(false) }

    var rates by remember { mutableStateOf<List<ShippingRate>?>(null) }
    var ratesLoading by remember { mutableStateOf(false) }
    var ratesError by remember { mutableStateOf<String?>(null) }
    var courierId by remember { mutableStateOf<String?>(null) }

    var submitting by remember { mutableStateOf(false) }
    var submitError by remember { mutableStateOf<String?>(null) }
    var created by remember { mutableStateOf<CreatedShipment?>(null) }

    /** Digits and a single dot. */
    fun decimal(raw: String): String {
        val filtered = raw.filter { it.isDigit() || it == '.' }
        val dot = filtered.indexOf('.')
        return if (dot >= 0) filtered.take(dot + 1) + filtered.substring(dot + 1).replace(".", "")
        else filtered
    }

    fun positive(text: String): Double? = text.toDoubleOrNull()?.takeIf { it > 0 }

    // A quote is for one parcel on one carrier — any change makes it stale.
    fun invalidateRates() {
        rates = null
        courierId = null
        ratesError = null
    }

    val weightGrams = positive(weightGramsText)?.roundToInt()?.takeIf { it > 0 }
    val lengthCm = positive(length)
    val breadthCm = positive(breadth)
    val heightCm = positive(height)
    val badWeight = weightGramsText.isNotBlank() && weightGrams == null
    // ISO yyyy-MM-dd, or null when the courier picks the slot.
    val pickupYmd = pickupEpochDay?.let { LocalDate.ofEpochDay(it).toString() }

    Dialog(
        onDismissRequest = { if (!submitting) onDismiss() },
        // decorFitsSystemWindows = false: a Compose Dialog only hands its
        // content the real system-bar / keyboard insets in this mode. With
        // the default (true) the insets read ZERO while the window still
        // draws behind the navigation bar on Android 15+, so the padding
        // below did nothing and the Create button sat under the back/home
        // bar (founder, 2026-12-06, after #2778).
        properties = DialogProperties(
            usePlatformDefaultWidth = false,
            decorFitsSystemWindows = false,
        ),
    ) {
        Surface(modifier = Modifier.fillMaxSize()) {
            // Keep the top bar clear of the status bar and the Create button
            // clear of the navigation bar and the keyboard.
            Column(modifier = Modifier.fillMaxSize().systemBarsPadding().imePadding()) {
                JytTopBar(
                    title = { Text(if (created == null) "Create shipment" else "Shipment created") },
                    navigationIcon = {
                        IconButton(onClick = onDismiss, enabled = !submitting) {
                            Icon(Icons.Filled.Close, contentDescription = "Close")
                        }
                    },
                )

                val done = created
                if (done != null) {
                    ShipmentCreatedView(
                        orderId = orderId,
                        shipment = done,
                        fallbackCarrierLabel = carrier.displayLabel,
                        requestedPickup = pickupYmd,
                        pickupSupported = carrier.pickup,
                        onDone = onDismiss,
                        onPickupBooked = onCreated,
                    )
                    return@Column
                }

                val blocked = blockedBy
                if (blocked != null) {
                    Column(
                        modifier = Modifier.fillMaxSize().padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(blocked, fontWeight = FontWeight.Medium)
                        Text(
                            "Its AWB, label and pickup are in the Shipments section of this order.",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        JytSecondaryButton(onClick = onDismiss, modifier = Modifier.fillMaxWidth()) {
                            Text("Close")
                        }
                    }
                    return@Column
                }

                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text(
                        "Book a carrier shipment (AWB + label) for this order from your registered pickup address. Weight (grams) and size are optional — leave them blank to use the carrier's defaults.",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )

                    Text("Carrier", fontWeight = FontWeight.SemiBold)
                    // A radio list, not a segmented row: four carriers don't fit
                    // side by side on a phone.
                    Column {
                        carriers.forEach { option ->
                            val selected = option.id == carrier.id
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .selectable(
                                        selected = selected,
                                        enabled = !submitting,
                                        onClick = {
                                            if (carrierId != option.id) {
                                                carrierId = option.id
                                                // Courier, quotes and pickup belong to one carrier.
                                                invalidateRates()
                                                pickupEpochDay = null
                                            }
                                        },
                                    )
                                    .padding(vertical = 2.dp),
                            ) {
                                RadioButton(selected = selected, onClick = null, enabled = !submitting)
                                Spacer(Modifier.width(8.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(option.displayLabel, fontWeight = FontWeight.Medium)
                                    if (option.isManual) {
                                        Text(
                                            "Booked by our team",
                                            fontSize = 12.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                        }
                    }
                    if (carrier.isManual) {
                        Surface(
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                if (carrier.id == "india_post") INDIA_POST_CREATE_HELPER
                                else "${carrier.displayLabel} is booked by our team. Send the details and we'll book it; the AWB and label will appear on this order, usually within a day.",
                                fontSize = 13.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                            )
                        }
                    }

                    Text("Parcel", fontWeight = FontWeight.SemiBold)
                    JytTextField(
                        value = weightGramsText,
                        onValueChange = {
                            weightGramsText = decimal(it)
                            invalidateRates()
                        },
                        label = { Text("Weight (grams)") },
                        placeholder = { Text("500") },
                        isError = badWeight,
                        supportingText = if (badWeight) {
                            { Text("Enter a weight above 0, e.g. 500") }
                        } else null,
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
                                onValueChange = {
                                    set(decimal(it))
                                    invalidateRates()
                                },
                                label = { Text("$label (cm)", fontSize = 12.sp) },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                singleLine = true,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }

                    // Live courier quotes — only carriers that offer them
                    // (today Shiprocket; web parity).
                    if (carrier.rates) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Courier", fontWeight = FontWeight.SemiBold)
                            Spacer(Modifier.weight(1f))
                            if (ratesLoading) {
                                CircularProgressIndicator(Modifier.size(20.dp))
                            } else {
                                JytTextButton(
                                    enabled = !submitting && !badWeight,
                                    onClick = {
                                        ratesLoading = true
                                        ratesError = null
                                        scope.launch {
                                            try {
                                                val quote = PartnerApi.get(context).inventoryOrderShippingRates(
                                                    orderId = orderId,
                                                    carrier = carrier.id,
                                                    weightGrams = weightGrams,
                                                    length = lengthCm,
                                                    breadth = breadthCm,
                                                    height = heightCm,
                                                )
                                                rates = sortRates(quote.rates)
                                                courierId = preselectedCourier(quote.rates)
                                            } catch (e: CancellationException) {
                                                throw e
                                            } catch (e: Exception) {
                                                rates = null
                                                ratesError = e.message ?: "Couldn't fetch courier rates."
                                            }
                                            ratesLoading = false
                                        }
                                    },
                                ) { Text("Get rates") }
                            }
                        }
                        val quoted = rates
                        when {
                            ratesError != null -> Text(
                                ratesError ?: "",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.error,
                            )
                            quoted == null -> Text(
                                "Optional — tap Get rates to choose a courier, or leave it for ${carrier.displayLabel} to assign one.",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            quoted.isEmpty() -> Text(
                                "No couriers available for this route.",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            else -> Column {
                                quoted.forEach { rate ->
                                    val id = rate.courierId
                                    val selected = id != null && id == courierId
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .selectable(
                                                selected = selected,
                                                enabled = id != null,
                                                onClick = { courierId = id },
                                            )
                                            .padding(vertical = 2.dp),
                                    ) {
                                        RadioButton(selected = selected, onClick = null, enabled = id != null)
                                        Spacer(Modifier.width(8.dp))
                                        Column(Modifier.weight(1f)) {
                                            Text(rate.courierName ?: "Courier", fontWeight = FontWeight.Medium)
                                            Text(
                                                buildString {
                                                    rate.estimatedDays?.let { append("${formatQuantity(it)} days") }
                                                    if (rate.isRecommended == true) {
                                                        if (isNotEmpty()) append(" · ")
                                                        append("Recommended")
                                                    }
                                                },
                                                fontSize = 12.sp,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                        Text(
                                            formatCurrency(rate.amount, rate.currencyCode ?: "INR"),
                                            fontWeight = FontWeight.Medium,
                                        )
                                    }
                                }
                            }
                        }
                    }

                    if (carrier.pickup) {
                        Text("Pickup date", fontWeight = FontWeight.SemiBold)
                        JytSecondaryButton(
                            onClick = { showDatePicker = true },
                            enabled = !submitting,
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Icon(Icons.Filled.CalendarMonth, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(pickupYmd?.let { formatYmd(it) } ?: "Choose pickup date (optional)")
                        }
                        Text(
                            "Optional — leave blank to book the pickup later from the shipment.",
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        if (pickupYmd != null) {
                            Text("Pickup time", fontWeight = FontWeight.SemiBold)
                            SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                                PICKUP_TIMES.forEachIndexed { index, slot ->
                                    SegmentedButton(
                                        selected = pickupTime == slot,
                                        onClick = { pickupTime = slot },
                                        shape = SegmentedButtonDefaults.itemShape(index, PICKUP_TIMES.size),
                                    ) { Text(slot, fontSize = 12.sp) }
                                }
                            }
                        }
                    }

                    if (!carrier.isManual) {
                        JytTextField(
                            value = declaredValueText,
                            onValueChange = { declaredValueText = decimal(it) },
                            label = { Text("Declared value (₹)") },
                            placeholder = { Text("Order total") },
                            supportingText = { Text("Optional. Leave blank to declare the order total.") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        JytTextField(
                            value = ewayBill,
                            onValueChange = { ewayBill = it },
                            label = { Text("E-way bill number") },
                            placeholder = { Text("12 digits") },
                            supportingText = {
                                Text("Needed when the parcel is worth more than ₹50,000. Or lower the declared value to ₹50,000 or less.")
                            },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }

                    if (carrier.isManual) {
                        JytTextField(
                            value = notes,
                            onValueChange = { notes = it.take(NOTES_MAX) },
                            label = { Text("Notes") },
                            placeholder = { Text("Optional — anything our team should know (parcel contents, timing…)") },
                            supportingText = { Text("${notes.length}/$NOTES_MAX") },
                            minLines = 3,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }

                    submitError?.let {
                        Text(it, fontSize = 13.sp, color = MaterialTheme.colorScheme.error)
                    }

                    JytPrimaryButton(
                        enabled = !submitting && !badWeight,
                        onClick = {
                            submitting = true
                            submitError = null
                            val dims = if (lengthCm != null || breadthCm != null || heightCm != null) {
                                CreateShipmentBody.Dimensions(lengthCm, breadthCm, heightCm)
                            } else null
                            val manual = carrier.isManual
                            val pickupDate = pickupYmd?.takeIf { carrier.pickup }
                            val body = CreateShipmentBody(
                                carrier = carrier.id,
                                weightGrams = weightGrams,
                                dimensionsCm = dims,
                                preferredCourierId = courierId?.takeIf { carrier.rates && !manual },
                                pickupDate = pickupDate?.takeIf { !manual },
                                pickupTime = if (pickupDate != null && !manual) pickupTime else null,
                                notes = notes.trim().take(NOTES_MAX).takeIf { manual && it.isNotEmpty() },
                                declaredValue = positive(declaredValueText)?.takeIf { !manual },
                                ewayBill = ewayBill.trim().takeIf { !manual && it.isNotEmpty() },
                            )
                            scope.launch {
                                try {
                                    val result = PartnerApi.get(context).createInventoryOrderShipment(orderId, body)
                                    if (manual || result.isBookingPending) {
                                        // Nothing is booked yet, so there is no AWB or label to show.
                                        submitting = false
                                        onBookingRequested(result.bookingStage)
                                        return@launch
                                    }
                                    created = result
                                    onCreated()
                                } catch (e: CancellationException) {
                                    throw e
                                } catch (e: Exception) {
                                    // The server's words — incl. the 409 for a second open India Post
                                    // request and the 400 for a parcel above ₹50,000 with no e-way bill.
                                    submitError = e.message ?: if (manual) "Couldn't request the booking." else "Couldn't create the shipment."
                                }
                                submitting = false
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        if (submitting) {
                            CircularProgressIndicator(
                                Modifier.size(18.dp),
                                color = MaterialTheme.colorScheme.onPrimary,
                                strokeWidth = 2.dp,
                            )
                        } else {
                            Text(if (carrier.isManual) "Request booking" else "Create shipment", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
    }

    if (showDatePicker) {
        // Today or later — a carrier can't collect in the past.
        val pickerState = rememberDatePickerState(
            initialSelectedDateMillis = (pickupEpochDay ?: todayEpochDay) * DAY_MILLIS,
            selectableDates = object : SelectableDates {
                override fun isSelectableDate(utcTimeMillis: Long): Boolean =
                    utcTimeMillis / DAY_MILLIS >= todayEpochDay

                override fun isSelectableYear(year: Int): Boolean =
                    year >= LocalDate.ofEpochDay(todayEpochDay).year
            },
        )
        DatePickerDialog(
            onDismissRequest = { showDatePicker = false },
            confirmButton = {
                JytTextButton(onClick = {
                    pickerState.selectedDateMillis?.let { pickupEpochDay = it / DAY_MILLIS }
                    showDatePicker = false
                }) { Text("OK") }
            },
            dismissButton = {
                JytTextButton(onClick = {
                    // Optional pickup — blank hands the slot to the courier.
                    pickupEpochDay = null
                    showDatePicker = false
                }) { Text("Leave blank") }
            },
        ) {
            DatePicker(state = pickerState)
        }
    }
}

/** The booking confirmation — the AWB is what the partner writes on the parcel. */
@Composable
private fun ShipmentCreatedView(
    orderId: String,
    shipment: CreatedShipment,
    fallbackCarrierLabel: String,
    requestedPickup: String?,
    pickupSupported: Boolean,
    onDone: () -> Unit,
    onPickupBooked: () -> Unit,
) {
    val uriHandler = LocalUriHandler.current
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            "The carrier has the shipment. Label the parcel with the AWB below.",
            fontSize = 13.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        StatRow("Carrier", carrierLabel(shipment.carrier).ifEmpty { fallbackCarrierLabel })
        val awb = shipment.awb?.takeIf { it.isNotBlank() }
        StatRow("AWB", awb ?: "—")
        shipment.trackingNumber?.takeIf { it.isNotBlank() && it != awb }?.let {
            StatRow("Tracking number", it)
        }
        val scheduled = shipment.pickup?.scheduledDate?.takeIf { it.isNotBlank() }
        when {
            scheduled != null -> StatRow("Pickup booked", formatYmd(scheduled))
            shipment.pickupError != null -> Text(
                "Pickup not booked: ${shipment.pickupError}. Book it below.",
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.error,
            )
            pickupSupported && requestedPickup == null -> Text(
                "No pickup yet — book one below when the parcel is packed.",
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        // The label to print and stick on the parcel, and the pickup if it isn't booked.
        shipment.shipmentId?.let { id ->
            ShipmentActions(
                orderId = orderId,
                shipmentId = id,
                // No "Book pickup" for a carrier without pickups (DTDC).
                hasPickup = scheduled != null || !pickupSupported,
                onPickupBooked = onPickupBooked,
            )
        } ?: shipment.labelUrl?.takeIf { it.startsWith("http") }?.let { url ->
            JytSecondaryButton(
                onClick = { runCatching { uriHandler.openUri(url) } },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("Open label") }
        }
        shipment.trackingUrl?.takeIf { it.startsWith("http") }?.let { url ->
            JytSecondaryButton(
                onClick = { runCatching { uriHandler.openUri(url) } },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("Open tracking") }
        }
        JytPrimaryButton(onClick = onDone, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
            Text("Done", fontWeight = FontWeight.SemiBold)
        }
    }
}
