package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.EnquiryQuoteForm
import com.jyt.partner.models.EnquiryQuoteRules
import com.jyt.partner.models.ExtraPer
import com.jyt.partner.models.FreightMode
import com.jyt.partner.models.PartnerEnquiry
import com.jyt.partner.models.QuoteFormExtra
import com.jyt.partner.models.QuoteFormLine
import com.jyt.partner.models.QuoteLineInfo
import com.jyt.partner.models.QuoteReadiness
import com.jyt.partner.models.QuoteReadinessBody
import com.jyt.partner.models.StoreProduct
import com.jyt.partner.models.formatMoney
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

private const val READINESS_DEBOUNCE_MS = 600L

/** The last courier check, and the basket it was for. */
private data class LiveCheck(
    val key: QuoteReadinessBody,
    val readiness: QuoteReadiness?,
    val failed: Boolean,
)

/**
 * #2856 — a supplier answers a buying request with a quote, on one screen.
 * The app twin of partner web's enquiry quote form: pick pieces from your
 * own store, your price and weight, the courier price worked out live,
 * optional extras, then send. The quote goes to the producer.
 */
@Composable
fun EnquiryQuoteScreen(enquiryId: String, onSent: (quoteId: String) -> Unit) {
    val context = LocalContext.current
    val api = remember { PartnerApi.get(context) }
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }

    var enquiry by remember { mutableStateOf<PartnerEnquiry?>(null) }
    var role by remember { mutableStateOf<String?>(null) }
    var products by remember { mutableStateOf<List<StoreProduct>>(emptyList()) }
    var currencies by remember { mutableStateOf<List<String>>(emptyList()) }
    var storeCurrency by remember { mutableStateOf("inr") }
    var noStore by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var form by remember { mutableStateOf<EnquiryQuoteForm?>(null) }
    var live by remember { mutableStateOf<LiveCheck?>(null) }
    var sending by remember { mutableStateOf(false) }

    suspend fun load() {
        try {
            val r = api.enquiry(enquiryId)
            val e = r.enquiry
            enquiry = e
            role = r.role
            val store = api.partnerStores().firstOrNull()
            if (store == null) {
                noStore = true
            } else {
                noStore = false
                storeCurrency = (store.defaultCurrency ?: "inr").lowercase()
                currencies = store.supportedCurrencies.map { it.currencyCode.lowercase() }.distinct()
                products = api.storeProducts(store.id).products.filter { it.variants.isNotEmpty() }
            }
            if (form == null && e != null) {
                var f = EnquiryQuoteRules.initialForm(e, storeCurrency)
                // Preselect the one product that obviously matches the ask.
                EnquiryQuoteRules.matchProductByTitle(e.title, products) { it.title }?.let { p ->
                    val first = f.lines.first().copy(
                        productId = p.id,
                        variantId = if (p.variants.size == 1) p.variants.first().id else "",
                    )
                    f = f.copy(lines = listOf(first))
                }
                form = f
            }
            errorText = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            errorText = e.message ?: "Couldn't load this buying request."
        } finally {
            loaded = true
        }
    }

    LaunchedEffect(enquiryId) { load() }

    fun rateOnFile(variantId: String): Double? =
        products.firstNotNullOfOrNull { it.rateOnFile(variantId, storeCurrency) }

    fun lineInfo(variantId: String): QuoteLineInfo {
        val product = products.firstOrNull { p -> p.variants.any { it.id == variantId } }
        val variant = product?.variants?.firstOrNull { it.id == variantId }
        val multi = (product?.variants?.size ?: 0) > 1
        val base = product?.title.orEmpty()
        val title = if (multi && !variant?.title.isNullOrBlank()) "$base (${variant?.title})" else base
        return QuoteLineInfo(
            weightKnown = EnquiryQuoteRules.catalogueWeight(variant?.weight?.value, product?.weight?.value) != null,
            priceKnown = rateOnFile(variantId) != null,
            title = title,
        )
    }

    val f = form
    val missing = f?.let { EnquiryQuoteRules.stillNeeded(it, ::lineInfo) }.orEmpty()
    val readinessKey: QuoteReadinessBody? =
        if (f != null && missing.isEmpty()) EnquiryQuoteRules.buildReadinessBody(f) else null

    // The courier price, worked out live: debounced, and only once nothing is
    // missing. A newer basket cancels the older check.
    LaunchedEffect(readinessKey) {
        val key = readinessKey ?: return@LaunchedEffect
        delay(READINESS_DEBOUNCE_MS)
        live = try {
            LiveCheck(key, api.quoteReadiness(key).readiness, failed = false)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            LiveCheck(key, null, failed = true)
        }
    }

    Box(Modifier.fillMaxSize()) {
        val e = enquiry
        when {
            e == null && errorText != null ->
                ErrorState("Couldn't load this buying request", errorText.orEmpty()) { scope.launch { load() } }
            !loaded || (e != null && f == null && errorText == null) -> DetailSkeleton(sections = 3)
            e == null || f == null -> EmptyState(
                icon = Icons.Filled.ShoppingBag,
                title = "Buying request not found.",
                subtitle = "It may have been removed.",
            )
            !EnquiryQuoteRules.canQuote(e, role) -> EmptyState(
                icon = Icons.Filled.ShoppingBag,
                title = "You can't quote on this request.",
                subtitle = "It is closed, or you declined it.",
            )
            noStore -> EmptyState(
                icon = Icons.Filled.ShoppingBag,
                title = "You need a store to quote.",
                subtitle = "Quotes are priced from your own store's products.",
            )
            else -> {
                val current = live?.takeIf { it.key == readinessKey }
                val readiness = current?.readiness
                val working = readinessKey != null && current == null
                val blocking = readiness?.blockingIssues.orEmpty()
                val extrasMissing = EnquiryQuoteRules.extrasNeeded(f.extras)
                val needed = EnquiryQuoteRules.stillNeededText(missing, extrasMissing, blocking.isNotEmpty())
                val canSend = missing.isEmpty() && extrasMissing.isEmpty() && blocking.isEmpty() && !sending
                val quoteCurrency = f.currencyCode
                val freight: Pair<Double, String>? = if (f.freightMode == FreightMode.HAND) {
                    EnquiryQuoteRules.handFreight(f)?.let { it to quoteCurrency }
                } else {
                    readiness?.freight?.chosen?.let { c ->
                        c.amount?.value?.let { it to (c.currencyCode ?: quoteCurrency).lowercase() }
                    }
                }
                val totals = EnquiryQuoteRules.totals(
                    f, ::lineInfo, ::rateOnFile, freight?.first, freight?.second, storeCurrency,
                )
                val producerName = e.buyerPartner?.name?.takeIf { it.isNotBlank() } ?: "the producer"
                // With the customer's email on the request, the backend sends
                // the quote to HER (she pays the supplier directly).
                val toCustomer = e.quotesGoToCustomer
                val customerName = e.forCustomerName?.trim()?.takeIf { it.isNotEmpty() }
                    ?: e.forCustomerEmail?.trim()?.takeIf { it.isNotEmpty() }
                    ?: "their customer"
                val producer = if (toCustomer) customerName else producerName

                fun update(block: (EnquiryQuoteForm) -> EnquiryQuoteForm) {
                    form = form?.let(block)
                }

                fun send() {
                    val snapshot = form ?: return
                    sending = true
                    scope.launch {
                        try {
                            val body = EnquiryQuoteRules.buildReadinessBody(snapshot)
                            // A preflight that cannot run must not block the
                            // send: the mint runs the same check first.
                            val check = try {
                                api.quoteReadiness(body).readiness
                            } catch (ce: CancellationException) {
                                throw ce
                            } catch (_: Exception) {
                                null
                            }
                            if (check != null) live = LiveCheck(body, check, failed = false)
                            if (check != null && !check.ready) {
                                snackbar.showSnackbar("This quote can't be sent yet. See Delivery for the reasons.")
                                return@launch
                            }
                            val id = api.mintQuote(EnquiryQuoteRules.buildMintBody(snapshot)).quote?.id
                            if (id.isNullOrBlank()) {
                                snackbar.showSnackbar("The quote was sent, but the app couldn't open it. Find it under Quotes.")
                            } else {
                                onSent(id)
                            }
                        } catch (ce: CancellationException) {
                            throw ce
                        } catch (ex: Exception) {
                            snackbar.showSnackbar(ex.message ?: "Could not send the quote.")
                        } finally {
                            sending = false
                        }
                    }
                }

                Column(
                    Modifier
                        .fillMaxSize()
                        .imePadding()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.md),
                    verticalArrangement = Arrangement.spacedBy(JytSpacing.md),
                ) {
                    // 1 — The request
                    FormCard("The request") {
                        Text(e.title, style = JytText.h3, color = JytTheme.colors.fgBase)
                        if (toCustomer) {
                            val email = e.forCustomerEmail?.trim()?.takeIf { it.isNotEmpty() }
                            Fact(
                                "Quote goes to",
                                if (email != null && email != customerName) "$customerName ($email)" else customerName,
                                "$producerName's customer. Accepts and pays you directly",
                            )
                        } else {
                            Fact("Quote goes to", producer, "Pays you")
                            e.forCustomerName?.trim()?.takeIf { it.isNotEmpty() }?.let {
                                Fact("For their customer", it, "Never sees your price")
                            }
                        }
                        val shipTo = listOfNotNull(
                            e.shipToAddress1?.takeIf { it.isNotBlank() },
                            e.shipToCity?.takeIf { it.isNotBlank() },
                            e.shipToPostalCode?.takeIf { it.isNotBlank() },
                            e.destinationCountryCode?.takeIf { it.isNotBlank() }?.uppercase(),
                        ).joinToString(", ").ifEmpty { "Not given yet" }
                        Fact("Ship to", shipTo, null)
                        e.details?.trim()?.takeIf { it.isNotEmpty() }?.let {
                            Text(it, style = JytText.small, color = JytTheme.colors.fgSubtle)
                        }
                        e.quantity?.let {
                            Text(
                                "They asked for ${com.jyt.partner.models.QuoteRules.plainNumber(it)}.",
                                style = JytText.small,
                                color = JytTheme.colors.fgSubtle,
                            )
                        }
                    }

                    // 2 — Your price
                    FormCard("Your price") {
                        if (products.isEmpty()) {
                            Text(
                                "Your store has no products to quote yet. Add the piece to your store first.",
                                style = JytText.small,
                                color = JytTheme.colors.fgError,
                            )
                        }
                        f.lines.forEachIndexed { index, line ->
                            if (index > 0) JytDivider(Modifier.padding(vertical = 4.dp))
                            LineEditor(
                                line = line,
                                products = products,
                                storeCurrency = storeCurrency,
                                rateOnFile = rateOnFile(line.variantId),
                                info = line.variantId.takeIf { it.isNotBlank() }?.let(::lineInfo),
                                onChange = { changed ->
                                    update { s -> s.copy(lines = s.lines.toMutableList().also { it[index] = changed }) }
                                },
                                onRemove = if (f.lines.size > 1) {
                                    { update { s -> s.copy(lines = s.lines.filterIndexed { i, _ -> i != index }) } }
                                } else null,
                            )
                        }
                        JytSecondaryButton(onClick = { update { it.copy(lines = it.lines + QuoteFormLine()) } }) {
                            Text("+ Add another product")
                        }
                        NumberField("Ready in (days), optional", f.readyInDays, "4") { v ->
                            update { it.copy(readyInDays = v) }
                        }
                        if (currencies.size > 1) {
                            PickerField(
                                label = "Quote currency",
                                value = f.currencyCode.uppercase(),
                                options = currencies.map { it to it.uppercase() },
                                onPick = { c -> update { it.copy(currencyCode = c) } },
                            )
                        }
                    }

                    // Extras
                    FormCard("Extras the producer can add") {
                        Text(
                            "Optional. The producer ticks the ones they want when they accept, like \"her own colour\" +500 a colour.",
                            style = JytText.small,
                            color = JytTheme.colors.fgSubtle,
                        )
                        f.extras.forEachIndexed { index, x ->
                            if (index > 0) JytDivider(Modifier.padding(vertical = 4.dp))
                            ExtraEditor(
                                extra = x,
                                quoteCurrency = quoteCurrency,
                                onChange = { changed ->
                                    update { s -> s.copy(extras = s.extras.toMutableList().also { it[index] = changed }) }
                                },
                                onRemove = { update { s -> s.copy(extras = s.extras.filterIndexed { i, _ -> i != index }) } },
                            )
                        }
                        if (f.extras.size < EnquiryQuoteRules.MAX_EXTRAS) {
                            JytSecondaryButton(onClick = { update { it.copy(extras = it.extras + QuoteFormExtra()) } }) {
                                Text("+ Add an extra")
                            }
                        }
                    }

                    // 3 — Delivery
                    FormCard("Delivery") {
                        JytTextField(
                            value = f.destinationCountryCode.uppercase(),
                            onValueChange = { v -> update { it.copy(destinationCountryCode = v.trim().take(2).lowercase()) } },
                            label = { Text("Ship to country (2 letters, e.g. IN)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        JytTextField(
                            value = f.destinationCity,
                            onValueChange = { v -> update { it.copy(destinationCity = v) } },
                            label = { Text("City") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        JytTextField(
                            value = f.destinationPostalCode,
                            onValueChange = { v -> update { it.copy(destinationPostalCode = v) } },
                            label = { Text("Postal code") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ModeButton("Courier price", f.freightMode == FreightMode.AUTO) {
                                update { it.copy(freightMode = FreightMode.AUTO) }
                            }
                            ModeButton("I'll enter freight", f.freightMode == FreightMode.HAND) {
                                update { it.copy(freightMode = FreightMode.HAND) }
                            }
                        }
                        if (f.freightMode == FreightMode.AUTO) {
                            val chosen = readiness?.freight?.chosen
                            val chosenAmount = chosen?.amount?.value
                            when {
                                readinessKey == null -> Hint("The courier price appears here once the piece, quantity, weight and ship-to are filled in.")
                                working -> Hint("Working out the courier price…")
                                chosenAmount != null -> {
                                    val grams = readiness?.freight?.totalWeightGrams?.value
                                    MoneyRow(
                                        (chosen?.name ?: "Courier") + (grams?.let { " · ${it.toLong()} g" } ?: ""),
                                        formatMoney(chosenAmount, chosen?.currencyCode ?: quoteCurrency),
                                    )
                                }
                                current?.failed == true -> ErrorText("Could not reach the courier just now. It is checked again when you send.")
                                !readiness?.freight?.error.isNullOrBlank() -> ErrorText(readiness?.freight?.error.orEmpty())
                            }
                        } else {
                            NumberField("Freight (${quoteCurrency.uppercase()})", f.freightAmount, null) { v ->
                                update { it.copy(freightAmount = v) }
                            }
                            Hint("In ${quoteCurrency.uppercase()}, the quote's currency.")
                            JytTextField(
                                value = f.freightBasis,
                                onValueChange = { v -> update { it.copy(freightBasis = v) } },
                                label = { Text("Where that figure came from (optional)") },
                                placeholder = { Text("e.g. India Post counter price") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                        blocking.forEach { issue -> ErrorText(issue.message ?: "This basket can't be quoted yet.") }
                        Hint(
                            if (EnquiryQuoteRules.isDomesticLane(null, f.destinationCountryCode, f.currencyCode)) {
                                "No import duty or VAT number needed."
                            } else {
                                "Import duty and taxes are paid by the buyer on arrival. To include them, send the quote from partner web."
                            },
                        )
                    }

                    // 4 — Note and terms
                    FormCard("Note and terms") {
                        JytTextField(
                            value = f.partnerNote,
                            onValueChange = { v -> update { it.copy(partnerNote = v) } },
                            label = { Text("Note to $producer (optional)") },
                            minLines = 2,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Hint(EnquiryQuoteRules.defaultTermsSummary(f.ttlDays) + ". Your own default terms apply when you have set them.")
                    }

                    // Summary
                    FormCard("Summary") {
                        if (totals.lines.isEmpty()) {
                            Hint("Pick a product and a quantity.")
                        }
                        totals.lines.forEach { l ->
                            MoneyRow(
                                "${l.quantity} × ${l.title.ifBlank { "—" }}" +
                                    (l.unit?.let { " × ${formatMoney(it, storeCurrency)}" } ?: ""),
                                l.subtotal?.let { formatMoney(it, storeCurrency) } ?: "price needed",
                            )
                        }
                        MoneyRow(
                            "Freight",
                            freight?.let { formatMoney(it.first, it.second) }
                                ?: if (f.freightMode == FreightMode.AUTO && working) "working out…" else "not yet",
                        )
                        JytDivider()
                        MoneyRow(
                            "Total so far",
                            when {
                                !totals.goodsKnown -> "—"
                                totals.total != null -> formatMoney(totals.total, storeCurrency)
                                else -> "${formatMoney(totals.goodsTotal, storeCurrency)} + freight"
                            },
                            strong = true,
                        )
                        val offered = EnquiryQuoteRules.buildExtras(f.extras)
                        if (offered.isNotEmpty()) {
                            Text("Extras they can add", style = JytText.smallPlus, color = JytTheme.colors.fgBase)
                            offered.forEach { x ->
                                val per = ExtraPer.entries.firstOrNull { it.wire == x.per } ?: ExtraPer.PIECE
                                MoneyRow(
                                    x.label,
                                    "+ ${formatMoney(x.amount, quoteCurrency)} ${EnquiryQuoteRules.extraPerPhrase(per, x.eachLabel)}",
                                )
                            }
                        }
                        if (needed.isNotEmpty()) {
                            Text("Still needed: $needed", style = JytText.small, color = JytTheme.colors.fgError)
                        }
                        JytPrimaryButton(onClick = ::send, enabled = canSend, modifier = Modifier.fillMaxWidth()) {
                            Text(if (sending) "Sending…" else "Send quote to $producer")
                        }
                    }
                }
            }
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
    }
}

@Composable
private fun FormCard(title: String, content: @Composable () -> Unit) {
    JytCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            JytSectionHeading(title)
            content()
        }
    }
}

@Composable
private fun Fact(label: String, value: String, hint: String?) {
    Column {
        Text(label, style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
        Text(value, style = JytText.smallPlus, color = JytTheme.colors.fgBase)
        hint?.let { Text(it, style = JytText.xsmall, color = JytTheme.colors.fgMuted) }
    }
}

@Composable
private fun Hint(text: String) {
    Text(text, style = JytText.small, color = JytTheme.colors.fgSubtle)
}

@Composable
private fun ErrorText(text: String) {
    Text(text, style = JytText.small, color = JytTheme.colors.fgError)
}

@Composable
private fun MoneyRow(label: String, value: String, strong: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            label,
            style = if (strong) JytText.compactSmallPlus else JytText.small,
            color = JytTheme.colors.fgBase,
            modifier = Modifier.weight(1f),
        )
        Text(value, style = if (strong) JytText.compactSmallPlus else JytText.small, color = JytTheme.colors.fgBase)
    }
}

@Composable
private fun ModeButton(label: String, selected: Boolean, onClick: () -> Unit) {
    if (selected) {
        JytPrimaryButton(onClick = onClick) { Text(label) }
    } else {
        JytSecondaryButton(onClick = onClick) { Text(label) }
    }
}

@Composable
private fun NumberField(
    label: String,
    value: String,
    placeholder: String?,
    isError: Boolean = false,
    supporting: String? = null,
    onChange: (String) -> Unit,
) {
    JytTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        placeholder = placeholder?.let { p -> { Text(p) } },
        supportingText = supporting?.let { s -> { Text(s) } },
        isError = isError,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun PickerField(
    label: String,
    value: String,
    options: List<Pair<String, String>>,
    onPick: (String) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
        Box {
            JytSecondaryButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
                Text("$value ▾", modifier = Modifier.weight(1f))
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                options.forEach { (id, text) ->
                    DropdownMenuItem(text = { Text(text) }, onClick = { open = false; onPick(id) })
                }
            }
        }
    }
}

@Composable
private fun LineEditor(
    line: QuoteFormLine,
    products: List<StoreProduct>,
    storeCurrency: String,
    rateOnFile: Double?,
    info: QuoteLineInfo?,
    onChange: (QuoteFormLine) -> Unit,
    onRemove: (() -> Unit)?,
) {
    val product = products.firstOrNull { it.id == line.productId }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        PickerField(
            label = "Product",
            value = product?.title?.takeIf { it.isNotBlank() } ?: "Pick a product",
            options = products.map { it.id to (it.title ?: "Untitled") },
            onPick = { id ->
                val p = products.firstOrNull { it.id == id }
                onChange(
                    line.copy(
                        productId = id,
                        variantId = if (p?.variants?.size == 1) p.variants.first().id else "",
                        weightGrams = "",
                    ),
                )
            },
        )
        if (product != null && product.variants.size > 1) {
            val variant = product.variants.firstOrNull { it.id == line.variantId }
            PickerField(
                label = "Size / colour",
                value = variant?.title?.takeIf { it.isNotBlank() } ?: "Pick one",
                options = product.variants.map { it.id to (it.title ?: it.id) },
                onPick = { id -> onChange(line.copy(variantId = id)) },
            )
        }
        NumberField("Quantity", line.quantity, null) { v -> onChange(line.copy(quantity = v)) }
        val needsPrice = info != null && !info.priceKnown
        NumberField(
            label = "Your price per piece (${storeCurrency.uppercase()})" + if (needsPrice) "" else ", optional",
            value = line.price,
            placeholder = rateOnFile?.let { com.jyt.partner.models.QuoteRules.plainNumber(it) },
            isError = needsPrice && EnquiryQuoteRules.parseAmount(line.price)?.let { it > 0 } != true,
            supporting = when {
                info == null -> null
                rateOnFile != null -> "Rate on file: ${formatMoney(rateOnFile, storeCurrency)}. Leave blank to use it."
                else -> "No price on file for this piece. Type your price."
            },
        ) { v -> onChange(line.copy(price = v)) }
        if (info != null && !info.weightKnown) {
            NumberField(
                label = "Weight of one piece (g)",
                value = line.weightGrams,
                placeholder = "250",
                supporting = "This product has no weight yet. Type it once; we use it for the courier price.",
            ) { v -> onChange(line.copy(weightGrams = v)) }
        }
        onRemove?.let {
            JytTextButton(onClick = it) { Text("Remove this product", color = JytTheme.colors.fgError) }
        }
    }
}

@Composable
private fun ExtraEditor(
    extra: QuoteFormExtra,
    quoteCurrency: String,
    onChange: (QuoteFormExtra) -> Unit,
    onRemove: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        JytTextField(
            value = extra.label,
            onValueChange = { onChange(extra.copy(label = it)) },
            label = { Text("What it is") },
            placeholder = { Text("e.g. Her own colour") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        NumberField("Price (${quoteCurrency.uppercase()})", extra.amount, null) { v ->
            onChange(extra.copy(amount = v))
        }
        PickerField(
            label = "Charged",
            value = extra.per.label,
            options = ExtraPer.entries.map { it.name to it.label },
            onPick = { name -> onChange(extra.copy(per = ExtraPer.valueOf(name))) },
        )
        if (extra.per == ExtraPer.EACH) {
            JytTextField(
                value = extra.eachLabel,
                onValueChange = { onChange(extra.copy(eachLabel = it)) },
                label = { Text("What one is called") },
                placeholder = { Text("e.g. colour") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        JytTextButton(onClick = onRemove) { Text("Remove this extra", color = JytTheme.colors.fgError) }
    }
}
