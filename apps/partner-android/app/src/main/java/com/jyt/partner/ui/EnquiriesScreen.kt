package com.jyt.partner.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ShoppingBag
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.ApiDate
import com.jyt.partner.models.BestQuote
import com.jyt.partner.models.EnquiryQuote
import com.jyt.partner.models.EnquiryRole
import com.jyt.partner.models.EnquiryRules
import com.jyt.partner.models.PartnerEnquiry
import com.jyt.partner.models.formatDate
import com.jyt.partner.models.formatMoney
import com.jyt.partner.ui.theme.JytShape
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Quotes are made and viewed on partner web (the quote form lives there). */
private const val PARTNER_WEB_URL = "https://partner.jaalyantra.com"

private fun quoteCreateUrl(enquiryId: String) =
    "$PARTNER_WEB_URL/orders/quotes/create?enquiry_id=${java.net.URLEncoder.encode(enquiryId, "UTF-8")}"

private fun quoteUrl(quoteId: String) = "$PARTNER_WEB_URL/orders/quotes/$quoteId"

private const val ENQUIRIES_PAGE = 50

private fun moneyIn(code: String): (Double?) -> String = { n -> if (n == null) "—" else formatMoney(n, code) }

@Composable
private fun EnquiryStatusBadge(status: String) {
    val tone = when (status) {
        "open" -> JytBadgeColor.GREEN
        "cancelled" -> JytBadgeColor.RED
        else -> JytBadgeColor.NEUTRAL
    }
    JytStatusBadge(EnquiryRules.enquiryStatusLabel(status), tone)
}

@Composable
private fun SupplierRowBadge(status: String, forBuyer: Boolean = false) {
    val tone = when (status) {
        "quoted" -> JytBadgeColor.BLUE
        "declined" -> JytBadgeColor.NEUTRAL
        else -> JytBadgeColor.ORANGE
    }
    JytStatusBadge(EnquiryRules.supplierStatusLabel(status, forBuyer), tone)
}

@Composable
private fun QuoteStatusBadge(status: String, accepted: Boolean) {
    val tone = when {
        accepted -> JytBadgeColor.BLUE
        status == "active" -> JytBadgeColor.GREEN
        status == "superseded" -> JytBadgeColor.ORANGE
        status == "revoked" -> JytBadgeColor.RED
        else -> JytBadgeColor.NEUTRAL
    }
    JytStatusBadge(EnquiryRules.quoteStatusLabel(status, accepted), tone)
}

/**
 * Orders → Requests (#2856): partner web's "Buying requests" list. Two views
 * of one list — what I asked JYT to source (role=buyer, with the quotes that
 * came in) and what I was invited to quote on (role=supplier, my own row).
 */
@Composable
fun EnquiriesScreen(onOpenEnquiry: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var role by rememberSaveable { mutableStateOf(EnquiryRole.BUYER) }
    var enquiries by remember { mutableStateOf<List<PartnerEnquiry>>(emptyList()) }
    var count by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var appending by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var seq by remember { mutableStateOf(0) }

    suspend fun load() {
        val mine = ++seq
        loading = enquiries.isEmpty()
        try {
            val p = PartnerApi.get(context).enquiries(role.query, ENQUIRIES_PAGE, 0)
            if (mine != seq) return
            enquiries = p.enquiries
            count = p.count
            errorText = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (mine == seq) errorText = e.message ?: "Couldn't load your buying requests."
        } finally {
            if (mine == seq) loading = false
        }
    }

    fun loadMore() {
        if (appending || enquiries.size >= count) return
        val mine = seq
        appending = true
        scope.launch {
            try {
                val p = PartnerApi.get(context).enquiries(role.query, ENQUIRIES_PAGE, enquiries.size)
                if (mine == seq) {
                    enquiries = enquiries + p.enquiries
                    // A short page means the server has nothing more.
                    if (p.enquiries.isEmpty()) count = enquiries.size
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
            } finally {
                appending = false
            }
        }
    }

    LaunchedEffect(role) {
        enquiries = emptyList()
        count = 0
        load()
    }

    Column(Modifier.fillMaxSize()) {
        SingleChoiceSegmentedButtonRow(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = JytSpacing.gutter),
        ) {
            EnquiryRole.entries.forEachIndexed { i, r ->
                SegmentedButton(
                    selected = r == role,
                    onClick = { role = r },
                    shape = SegmentedButtonDefaults.itemShape(i, EnquiryRole.entries.size),
                ) { Text(r.label) }
            }
        }
        Text(
            if (role == EnquiryRole.BUYER)
                "What you asked JYT to source. Suppliers send their quotes here, and you accept and pay the one you want."
            else "Producers looking for what you make. Send a quote from your own store, or decline.",
            style = JytText.small,
            color = JytTheme.colors.fgSubtle,
            modifier = Modifier.padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.sm),
        )
        Refreshable(
            refreshing = refreshing,
            onRefresh = { scope.launch { refreshing = true; load(); refreshing = false } },
        ) {
            when {
                errorText != null && enquiries.isEmpty() ->
                    ErrorState("Couldn't load buying requests", errorText.orEmpty()) { scope.launch { load() } }
                enquiries.isEmpty() && loading -> ListSkeleton(thumb = false)
                enquiries.isEmpty() -> LazyColumn(Modifier.fillMaxSize()) {
                    // A LazyColumn so pull-to-refresh still works when empty.
                    item("empty") {
                        EmptyState(
                            icon = Icons.Filled.ShoppingBag,
                            title = "No buying requests",
                            subtitle = if (role == EnquiryRole.BUYER)
                                "No buying requests yet. Tell JYT what you need and we will ask suppliers to quote."
                            else "No buying requests have been sent to you yet.",
                        )
                    }
                }
                else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 12.dp)) {
                    items(enquiries, key = { it.id }) { e ->
                        if (role == EnquiryRole.BUYER) BuyerRow(e) { onOpenEnquiry(e.id) }
                        else SupplierRow(e) { onOpenEnquiry(e.id) }
                    }
                    if (enquiries.size < count) {
                        item("more") {
                            LaunchedEffect(enquiries.size) { loadMore() }
                            Box(Modifier.fillMaxWidth().padding(16.dp)) {
                                androidx.compose.material3.CircularProgressIndicator(
                                    Modifier.align(Alignment.Center).padding(4.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun BuyerRow(e: PartnerEnquiry, onClick: () -> Unit) {
    val quotes = e.quotes.orEmpty()
    val best = remember(e) { EnquiryRules.bestLandedQuote(quotes) }
    val summary = EnquiryRules.enquirySummaryLine(e)
    // An accepted quote is no longer an offer to compare, so it is not "lowest".
    val accepted = quotes.firstOrNull { it.isAccepted }
    JytCard(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 5.dp),
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    e.title,
                    style = JytText.compactMediumPlus,
                    color = JytTheme.colors.fgBase,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.padding(start = 6.dp))
                EnquiryStatusBadge(e.status)
            }
            Text(
                listOf(summary, if (quotes.size == 1) "1 quote" else "${quotes.size} quotes")
                    .filter { it.isNotEmpty() }.joinToString(" · "),
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
            )
            val right = when {
                accepted != null -> {
                    val pays = accepted.grossTotal ?: accepted.quotedLandedTotal
                    val amount = pays?.let { formatMoney(it, accepted.currencyCode) } ?: "—"
                    val gst = if (accepted.grossTotal == null && accepted.quotedLandedTotal != null) " + GST" else ""
                    "Accepted · $amount$gst"
                }
                best is BestQuote.Best -> "Lowest: ${formatMoney(best.amount, best.currencyCode)}"
                best is BestQuote.MixedCurrencies -> "Quotes in different currencies"
                else -> "No quotes yet"
            }
            Text(
                right,
                style = if (accepted != null || best is BestQuote.Best) JytText.compactSmallPlus else JytText.small,
                color = if (accepted != null || best is BestQuote.Best) JytTheme.colors.fgBase else JytTheme.colors.fgMuted,
            )
        }
    }
}

@Composable
private fun SupplierRow(e: PartnerEnquiry, onClick: () -> Unit) {
    val mine = EnquiryRules.mySupplierRow(e)
    val summary = EnquiryRules.enquirySummaryLine(e)
    JytCard(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 5.dp),
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                e.title,
                style = JytText.compactMediumPlus,
                color = JytTheme.colors.fgBase,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOf(e.buyerPartner?.name ?: "Producer", summary)
                    .filter { it.isNotEmpty() }.joinToString(" · "),
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                if (e.status != "open") EnquiryStatusBadge(e.status)
                mine?.let { SupplierRowBadge(it.status) }
            }
        }
    }
}

/**
 * One buying request. The same page for both sides; the server says which
 * side we are on (`role`). Buyer: the ask and every quote, each with
 * "Accept & pay". Supplier: the ask, and make a quote (on partner web) or
 * decline.
 */
@Composable
fun EnquiryDetailScreen(
    enquiryId: String,
    /** #2856 — the in-app quote form; null opens partner web instead. */
    onMakeQuote: (() -> Unit)? = null,
    /** The in-app quote page; null opens partner web instead. */
    onViewQuote: ((String) -> Unit)? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val uri = LocalUriHandler.current
    val snackbar = remember { SnackbarHostState() }
    var enquiry by remember { mutableStateOf<PartnerEnquiry?>(null) }
    var role by remember { mutableStateOf<String?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var confirmDecline by remember { mutableStateOf(false) }
    var confirmAccept by remember { mutableStateOf<EnquiryQuote?>(null) }
    // Per quote, after accepting: the checkout link to reopen, or "link coming".
    val checkoutUrls = remember { mutableStateMapOf<String, String>() }
    val linkComing = remember { mutableStateMapOf<String, Boolean>() }

    suspend fun load() {
        try {
            val r = PartnerApi.get(context).enquiry(enquiryId)
            enquiry = r.enquiry
            role = r.role
            errorText = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            errorText = e.message ?: "Couldn't load this buying request."
        } finally {
            loaded = true
        }
    }

    fun open(url: String) {
        runCatching { uri.openUri(url) }
    }

    LaunchedEffect(enquiryId) { load() }

    Box(Modifier.fillMaxSize()) {
        val e = enquiry
        when {
            e == null && errorText != null ->
                ErrorState("Couldn't load this buying request", errorText.orEmpty()) { scope.launch { load() } }
            e == null && !loaded -> DetailSkeleton(sections = 2)
            e == null -> EmptyState(
                icon = Icons.Filled.ShoppingBag,
                title = "Buying request not found.",
                subtitle = "It may have been removed.",
            )
            else -> Refreshable(
                refreshing = refreshing,
                onRefresh = { scope.launch { refreshing = true; load(); refreshing = false } },
            ) {
                Column(
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.md),
                    verticalArrangement = Arrangement.spacedBy(JytSpacing.md),
                ) {
                    val isBuyer = role == "buyer"
                    AskCard(e, isBuyer)
                    if (isBuyer) {
                        SuppliersAsked(e)
                        BuyerQuotes(
                            enquiry = e,
                            busy = busy,
                            checkoutUrls = checkoutUrls,
                            linkComing = linkComing,
                            onAccept = { confirmAccept = it },
                            onOpenUrl = ::open,
                        )
                    } else {
                        SupplierReply(
                            enquiry = e,
                            busy = busy,
                            inApp = onMakeQuote != null,
                            onMakeQuote = { onMakeQuote?.invoke() ?: open(quoteCreateUrl(e.id)) },
                            onViewQuote = { id -> onViewQuote?.invoke(id) ?: open(quoteUrl(id)) },
                            onDecline = { confirmDecline = true },
                        )
                    }
                }
            }
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
    }

    if (confirmDecline) {
        AlertDialog(
            onDismissRequest = { if (!busy) confirmDecline = false },
            title = { Text("Decline this buying request?") },
            text = { Text("We will tell JYT you are not quoting for this. You cannot quote on it after declining.") },
            confirmButton = {
                TextButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            try {
                                PartnerApi.get(context).declineEnquiry(enquiryId)
                                confirmDecline = false
                                load()
                                snackbar.showSnackbar("Buying request declined.")
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                confirmDecline = false
                                snackbar.showSnackbar(e.message ?: "Could not decline.")
                            } finally {
                                busy = false
                            }
                        }
                    },
                ) { Text("Decline", color = JytTheme.colors.fgError) }
            },
            dismissButton = {
                TextButton(enabled = !busy, onClick = { confirmDecline = false }) { Text("Cancel") }
            },
        )
    }

    confirmAccept?.let { quote ->
        val total = EnquiryRules.payTotal(quote, moneyIn(quote.currencyCode))
        AlertDialog(
            onDismissRequest = { if (!busy) confirmAccept = null },
            title = { Text("Accept this quote?") },
            text = {
                Text(
                    "You are accepting ${quote.supplierName ?: "this supplier"}'s quote for $total, delivered. " +
                        "Next you pay: either the payment page opens, or JYT emails you a payment link.",
                )
            },
            confirmButton = {
                TextButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            try {
                                val res = PartnerApi.get(context).acceptEnquiryQuote(enquiryId, quote.id)
                                confirmAccept = null
                                val url = res.checkoutUrl?.takeIf { it.isNotBlank() }
                                if (url != null) {
                                    checkoutUrls[quote.id] = url
                                    open(url)
                                    load()
                                    snackbar.showSnackbar("Quote accepted. Opening the payment page.")
                                } else {
                                    linkComing[quote.id] = true
                                    load()
                                    snackbar.showSnackbar("Quote accepted. JYT will email you a payment link.")
                                }
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                confirmAccept = null
                                snackbar.showSnackbar(e.message ?: "Could not accept the quote.")
                            } finally {
                                busy = false
                            }
                        }
                    },
                ) { Text("Accept & pay") }
            },
            dismissButton = {
                TextButton(enabled = !busy, onClick = { confirmAccept = null }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun AskCard(e: PartnerEnquiry, isBuyer: Boolean) {
    JytCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(e.title, style = JytText.h2, color = JytTheme.colors.fgBase, modifier = Modifier.weight(1f))
                Spacer(Modifier.padding(start = 6.dp))
                EnquiryStatusBadge(e.status)
            }
            Text(
                listOfNotNull(
                    if (isBuyer) null else (e.buyerPartner?.name ?: "Producer"),
                    EnquiryRules.enquirySummaryLine(e).takeIf { it.isNotEmpty() },
                    "Asked ${formatDate(ApiDate.parse(e.createdAt))}",
                ).joinToString(" · "),
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
            )
            JytDivider(Modifier.padding(vertical = 4.dp))
            Text(
                e.details?.trim()?.takeIf { it.isNotEmpty() } ?: "No further details.",
                style = JytText.small,
                color = JytTheme.colors.fgBase,
            )
        }
    }
}

/**
 * Who JYT asked to quote, and whether each has answered (2026-12-20). Before
 * anyone quotes, "We have asked 1 supplier" alone doesn't say who.
 */
@Composable
private fun SuppliersAsked(enquiry: PartnerEnquiry) {
    val suppliers = enquiry.suppliers
    if (suppliers.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
        Text("Suppliers asked", style = JytText.h2, color = JytTheme.colors.fgBase)
        suppliers.forEach { s ->
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    s.supplierPartner?.name ?: "Supplier",
                    style = JytText.small,
                    color = JytTheme.colors.fgBase,
                    modifier = Modifier.weight(1f).padding(end = JytSpacing.sm),
                )
                SupplierRowBadge(s.status, forBuyer = true)
            }
        }
    }
}

@Composable
private fun BuyerQuotes(
    enquiry: PartnerEnquiry,
    busy: Boolean,
    checkoutUrls: Map<String, String>,
    linkComing: Map<String, Boolean>,
    onAccept: (EnquiryQuote) -> Unit,
    onOpenUrl: (String) -> Unit,
) {
    val quotes = enquiry.quotes.orEmpty()
    val best = EnquiryRules.bestLandedQuote(quotes)
    val invited = enquiry.suppliers.size
    Column(verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
        Text("Quotes for you", style = JytText.h2, color = JytTheme.colors.fgBase)
        Text(
            when {
                quotes.isNotEmpty() ->
                    "Prices are delivered to you, freight included. Each quote shows its GST and the total you pay. Accept one to pay for it."
                invited > 0 ->
                    "We have asked ${if (invited == 1) "1 supplier" else "$invited suppliers"}. Their quotes will show here."
                else -> "Quotes from suppliers will show here."
            },
            style = JytText.small,
            color = JytTheme.colors.fgSubtle,
        )
        quotes.forEach { q ->
            QuoteCard(
                quote = q,
                isBest = quotes.size > 1 && best is BestQuote.Best && best.quoteId == q.id,
                busy = busy,
                checkoutUrl = checkoutUrls[q.id],
                linkComing = linkComing[q.id] == true,
                onAccept = { onAccept(q) },
                onOpenUrl = onOpenUrl,
            )
        }
    }
}

@Composable
private fun QuoteCard(
    quote: EnquiryQuote,
    isBest: Boolean,
    busy: Boolean,
    checkoutUrl: String?,
    linkComing: Boolean,
    onAccept: () -> Unit,
    onOpenUrl: (String) -> Unit,
) {
    val money = moneyIn(quote.currencyCode)
    val status = EnquiryRules.quoteEffectiveStatus(quote)
    val accepted = quote.isAccepted
    val viaJyt = quote.payment?.via == "jyt_link"
    val linkSentAt = quote.payment?.linkSentAt
    val acceptable = EnquiryRules.canAcceptQuote(quote)
    val gst = EnquiryRules.quoteGstLine(quote, money)
    val payTotal = gst.total ?: "${money(quote.quotedLandedTotal)} + GST"

    JytCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    quote.supplierName ?: "Supplier",
                    style = JytText.compactMediumPlus,
                    color = JytTheme.colors.fgBase,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                QuoteStatusBadge(status, accepted)
                if (isBest) Text("Lowest total", style = JytText.compactXsmallPlus, color = JytTheme.colors.fgInteractive)
            }
            Text(
                quote.expiresAt?.let { "Valid until ${formatDate(ApiDate.parse(it))}" } ?: "No expiry",
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
            )

            quote.lines.forEach { l ->
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    DesignThumb(l.title, l.thumbnail, 40)
                    Column(Modifier.weight(1f)) {
                        Text(l.title ?: "Item", style = JytText.small, color = JytTheme.colors.fgBase, maxLines = 2)
                        Text(
                            "${formatQuantity(l.quantity)} × ${money(l.quotedUnitAmount)}",
                            style = JytText.small,
                            color = JytTheme.colors.fgSubtle,
                        )
                    }
                    Text(money(l.quotedSubtotal), style = JytText.small, color = JytTheme.colors.fgBase)
                }
            }

            JytDivider()
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                MoneyLine("Items", money(quote.quotedSubtotal))
                MoneyLine("Freight", money(quote.quotedFreight))
                MoneyLine("Landed total", money(quote.quotedLandedTotal))
                MoneyLine(gst.label, gst.value)
                MoneyLine("Total to pay", payTotal, strong = true)
            }

            if (quote.isToCustomer) {
                // Sent to the producer's own customer: she accepts and pays
                // from her email. No Accept here.
                Note {
                    Text(quote.customerStatusLine, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
                    Text(
                        if (accepted) "They pay ${quote.supplierName ?: "the supplier"} directly."
                        else "Emailed to ${quote.sentToEmail ?: "your customer"}. They accept and pay from that email; you don't need to do anything.",
                        style = JytText.small,
                        color = JytTheme.colors.fgSubtle,
                    )
                }
            }

            // canAcceptQuote is already false for a customer-addressed quote.
            if (acceptable && checkoutUrl == null && !linkComing) {
                JytPrimaryButton(onClick = onAccept, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                    Text("Accept & pay")
                }
            }

            if (checkoutUrl != null) {
                Note {
                    Text(
                        "Accepted. If the payment page did not open, tap below.",
                        style = JytText.small,
                        color = JytTheme.colors.fgBase,
                    )
                    JytSecondaryButton(onClick = { onOpenUrl(checkoutUrl) }) { Text("Open payment page") }
                }
            }

            if (quote.isToCustomer) {
                // Her payment runs from her own email; nothing for the producer here.
            } else if (linkSentAt != null) {
                Note {
                    Text(
                        "We emailed you a payment link on ${formatDate(ApiDate.parse(linkSentAt))}. Pay from that email to confirm the order.",
                        style = JytText.small,
                        color = JytTheme.colors.fgBase,
                    )
                }
            } else if (linkComing || (accepted && viaJyt)) {
                Note {
                    Text(
                        "Accepted. JYT will email you a payment link shortly.",
                        style = JytText.small,
                        color = JytTheme.colors.fgBase,
                    )
                }
            }
        }
    }
}

@Composable
private fun SupplierReply(
    enquiry: PartnerEnquiry,
    busy: Boolean,
    inApp: Boolean,
    onMakeQuote: () -> Unit,
    onViewQuote: (String) -> Unit,
    onDecline: () -> Unit,
) {
    val mine = EnquiryRules.mySupplierRow(enquiry)
    val open = enquiry.status == "open"
    val canQuote = open && mine != null && mine.status != "declined"
    val canDecline = open && mine?.status == "invited"
    JytCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Your reply", style = JytText.h2, color = JytTheme.colors.fgBase)
                mine?.let { SupplierRowBadge(it.status) }
            }
            Text(
                when {
                    !open -> "This buying request is no longer open."
                    mine?.status == "declined" -> "You declined this buying request."
                    mine?.status == "quoted" -> "You have sent a quote. You can send a new one if your prices change."
                    else -> "Quote from your own store at your trade prices. The producer sees your quote next to others and pays for the one they choose."
                },
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
            )
            if (canQuote) {
                JytPrimaryButton(onClick = onMakeQuote, modifier = Modifier.fillMaxWidth()) {
                    Text(if (mine?.status == "quoted") "Make a new quote" else "Make a quote")
                }
            }
            mine?.quoteId?.takeIf { it.isNotBlank() }?.let { qid ->
                JytSecondaryButton(onClick = { onViewQuote(qid) }, modifier = Modifier.fillMaxWidth()) {
                    Text("View my quote")
                }
            }
            if (canDecline) {
                JytSecondaryButton(onClick = onDecline, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                    Text("Decline")
                }
            }
            if (!inApp && (canQuote || mine?.quoteId != null)) {
                Text(
                    "Quotes open on partner web in your browser.",
                    style = JytText.small,
                    color = JytTheme.colors.fgMuted,
                )
            }
        }
    }
}

@Composable
private fun MoneyLine(label: String, value: String, strong: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(
            label,
            style = if (strong) JytText.compactSmallPlus else JytText.small,
            color = if (strong) JytTheme.colors.fgBase else JytTheme.colors.fgSubtle,
            modifier = Modifier.weight(1f),
        )
        Text(
            value,
            style = if (strong) JytText.compactSmallPlus else JytText.small,
            color = JytTheme.colors.fgBase,
        )
    }
}

/** partner web's `rounded-md bg-ui-bg-subtle p-3` note. */
@Composable
private fun Note(content: @Composable () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .background(JytTheme.colors.bgSubtle, JytShape.control)
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) { content() }
}
