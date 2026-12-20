package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.RequestQuote
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.ApiDate
import com.jyt.partner.models.PartnerQuote
import com.jyt.partner.models.PartnerQuoteEvent
import com.jyt.partner.models.PartnerQuotePaymentSchedule
import com.jyt.partner.models.QuoteRules
import com.jyt.partner.models.formatDate
import com.jyt.partner.models.formatMoney
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Locale

/** Making a quote is a long form; it stays on partner web. */
private const val QUOTES_WEB_URL = "https://partner.jaalyantra.com"
const val QUOTE_CREATE_URL = "$QUOTES_WEB_URL/orders/quotes/create"

private const val QUOTES_PAGE = 20

private fun quoteMoney(amount: Double?, currency: String?): String =
    if (amount == null) "—" else formatMoney(amount, (currency ?: "inr").ifBlank { "inr" })

private fun dateTime(raw: String?): String {
    val d = ApiDate.parse(raw) ?: return "—"
    return SimpleDateFormat("MMM d, yyyy, h:mm a", Locale.US).format(d)
}

@Composable
private fun QuoteStatusBadge(status: String) {
    val tone = when (status) {
        "active" -> JytBadgeColor.GREEN
        // Not red: a newer quote replaced it; nobody withdrew it.
        "superseded" -> JytBadgeColor.ORANGE
        "revoked" -> JytBadgeColor.RED
        // Not red either: the offer ran out its clock.
        else -> JytBadgeColor.NEUTRAL
    }
    JytStatusBadge(QuoteRules.statusLabel(status), tone)
}

/**
 * Orders › Quotes & requests › Quotes — partner web's quote-list-table:
 * buyer (company, else name) with the email it went to, lines · units,
 * landed total, views, status, expiry. "Create" opens partner web.
 */
@Composable
fun QuotesScreen(onOpenQuote: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val uri = LocalUriHandler.current
    var quotes by remember { mutableStateOf<List<PartnerQuote>>(emptyList()) }
    var count by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var appending by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var seq by remember { mutableStateOf(0) }

    suspend fun load() {
        val mine = ++seq
        loading = quotes.isEmpty()
        try {
            val p = PartnerApi.get(context).quotes(QUOTES_PAGE, 0)
            if (mine != seq) return
            quotes = p.quotes
            count = p.count
            errorText = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (mine == seq) errorText = e.message ?: "Couldn't load your quotes."
        } finally {
            if (mine == seq) loading = false
        }
    }

    fun loadMore() {
        if (appending || quotes.size >= count) return
        val mine = seq
        appending = true
        scope.launch {
            try {
                val p = PartnerApi.get(context).quotes(QUOTES_PAGE, quotes.size)
                if (mine == seq) {
                    quotes = quotes + p.quotes
                    if (p.quotes.isEmpty()) count = quotes.size
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
            } finally {
                appending = false
            }
        }
    }

    LaunchedEffect(Unit) { load() }

    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm),
        ) {
            Text(
                "Shareable B2B prices. A quote mints the buyer's own price list, so the number you send is the number their cart charges.",
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
                modifier = Modifier.weight(1f),
            )
            JytSecondaryButton(onClick = { runCatching { uri.openUri(QUOTE_CREATE_URL) } }) {
                Text("Create")
            }
        }
        Refreshable(
            refreshing = refreshing,
            onRefresh = { scope.launch { refreshing = true; load(); refreshing = false } },
        ) {
            when {
                errorText != null && quotes.isEmpty() ->
                    ErrorState("Couldn't load quotes", errorText.orEmpty()) { scope.launch { load() } }
                quotes.isEmpty() && loading -> ListSkeleton(thumb = false)
                quotes.isEmpty() -> LazyColumn(Modifier.fillMaxSize()) {
                    // A LazyColumn so pull-to-refresh still works when empty.
                    item("empty") {
                        EmptyState(
                            icon = Icons.Filled.RequestQuote,
                            title = "No quotes yet",
                            subtitle = "Quotes you send buyers show up here. Tap Create to make one on partner web.",
                        )
                    }
                }
                else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 12.dp)) {
                    item("count") { JytGroupLabel("$count quote${if (count == 1) "" else "s"}") }
                    // Keyed by index when a row has no id: a duplicate key
                    // would crash the whole list, which is what this guards.
                    itemsIndexed(quotes, key = { i, q -> q.id.ifEmpty { "row-$i" } + "#$i" }) { _, q ->
                        QuoteRow(q, enabled = q.id.isNotEmpty()) { onOpenQuote(q.id) }
                    }
                    if (quotes.size < count) {
                        item("more") {
                            LaunchedEffect(quotes.size) { loadMore() }
                            Box(Modifier.fillMaxWidth().padding(16.dp)) {
                                CircularProgressIndicator(Modifier.align(Alignment.Center).size(28.dp))
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun QuoteRow(q: PartnerQuote, enabled: Boolean, onClick: () -> Unit) {
    val status = QuoteRules.effectiveStatus(q)
    val currency = q.currencyCode
    JytCard(
        onClick = { if (enabled) onClick() },
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 5.dp),
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    QuoteRules.buyer(q) ?: "—",
                    style = JytText.compactMediumPlus,
                    color = JytTheme.colors.fgBase,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.size(6.dp))
                Text(
                    quoteMoney(q.quotedLandedTotal?.value, currency),
                    style = JytText.compactSmallPlus,
                    color = if (q.quotedLandedTotal?.value == null) JytTheme.colors.fgMuted else JytTheme.colors.fgBase,
                )
            }
            q.emailSentTo?.takeIf { it.isNotBlank() }?.let {
                Text(it, style = JytText.small, color = JytTheme.colors.fgSubtle, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                if (QuoteRules.isAccepted(q)) JytStatusBadge("Accepted", JytBadgeColor.BLUE)
                QuoteStatusBadge(status)
                Text(
                    QuoteRules.linesSummary(q),
                    style = JytText.small,
                    color = JytTheme.colors.fgSubtle,
                    maxLines = 1,
                )
            }
            Text(
                listOf(
                    QuoteRules.viewsLabel(q),
                    "Expires " + (q.expiresAt?.let { formatDate(ApiDate.parse(it)) } ?: "never"),
                ).joinToString(" · "),
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
                maxLines = 1,
            )
        }
    }
}

/**
 * One quote — partner web's quote-detail: who, the money (landed total,
 * freight, tax with its status), terms, lines, payment once accepted, and
 * the activity. "Withdraw" is offered while the quote stands and is not
 * accepted, behind web's own warning.
 */
@Composable
fun QuoteDetailScreen(quoteId: String) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    var quote by remember { mutableStateOf<PartnerQuote?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var confirmRevoke by remember { mutableStateOf(false) }

    suspend fun load() {
        try {
            quote = PartnerApi.get(context).quote(quoteId).quote
            errorText = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            errorText = e.message ?: "Couldn't load this quote."
        } finally {
            loaded = true
        }
    }

    LaunchedEffect(quoteId) { load() }

    Box(Modifier.fillMaxSize()) {
        val q = quote
        when {
            q == null && errorText != null ->
                ErrorState("Couldn't load this quote", errorText.orEmpty()) { scope.launch { load() } }
            q == null && !loaded -> DetailSkeleton(sections = 3)
            q == null -> EmptyState(
                icon = Icons.Filled.RequestQuote,
                title = "Quote not found.",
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
                    QuoteSummaryCard(q, busy = busy, onRevoke = { confirmRevoke = true })
                    QuoteLinesCard(q)
                    if (QuoteRules.isAccepted(q)) QuotePaymentCard(q)
                    QuoteActivityCard(q.events.orEmpty())
                }
            }
        }
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter))
    }

    if (confirmRevoke) {
        AlertDialog(
            onDismissRequest = { if (!busy) confirmRevoke = false },
            title = { Text("Withdraw this quote?") },
            text = {
                Text(
                    "The buyer's link stops working immediately and the prices frozen for them are deleted — " +
                        "including in any cart they have already built. This cannot be undone; a corrected quote " +
                        "has to be minted fresh, which sends them a new number.",
                )
            },
            confirmButton = {
                TextButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            try {
                                PartnerApi.get(context).revokeQuote(quoteId)
                                confirmRevoke = false
                                load()
                                snackbar.showSnackbar("Quote withdrawn. The buyer's link is dead.")
                            } catch (e: CancellationException) {
                                throw e
                            } catch (e: Exception) {
                                confirmRevoke = false
                                // The route's refusals are written for the partner.
                                snackbar.showSnackbar(e.message ?: "Could not withdraw the quote.")
                            } finally {
                                busy = false
                            }
                        }
                    },
                ) { Text("Withdraw", color = JytTheme.colors.fgError) }
            },
            dismissButton = {
                TextButton(enabled = !busy, onClick = { confirmRevoke = false }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun QuoteField(label: String, value: String, trailing: (@Composable () -> Unit)? = null) {
    Row(
        Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm),
    ) {
        Text(label, style = JytText.small, color = JytTheme.colors.fgSubtle)
        Spacer(Modifier.weight(1f))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(value, style = JytText.small, color = JytTheme.colors.fgBase, textAlign = TextAlign.End)
            trailing?.invoke()
        }
    }
}

@Composable
private fun QuoteSummaryCard(q: PartnerQuote, busy: Boolean, onRevoke: () -> Unit) {
    val currency = q.currencyCode
    val status = QuoteRules.effectiveStatus(q)
    JytCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(QuoteRules.buyer(q) ?: "Quote", style = JytText.h2, color = JytTheme.colors.fgBase)
            q.emailSentTo?.takeIf { it.isNotBlank() }?.let {
                Text(it, style = JytText.small, color = JytTheme.colors.fgSubtle)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                // Acceptance is its own badge: an accepted quote is still an
                // active one until it is paid.
                if (QuoteRules.isAccepted(q)) JytStatusBadge("Accepted", JytBadgeColor.BLUE)
                QuoteStatusBadge(status)
            }
            JytDivider(Modifier.padding(vertical = 2.dp))

            QuoteField("Landed total", quoteMoney(q.quotedLandedTotal?.value, currency))
            QuoteField("Freight", quoteMoney(q.quotedFreight?.value, currency)) {
                // A typed number and a carrier's number carry different confidence.
                if (q.quotedFreightSource == "manual") JytStatusBadge("By hand", JytBadgeColor.ORANGE)
            }
            q.quotedFreightBasis?.takeIf { it.isNotBlank() }?.let {
                QuoteField("Freight basis", it)
            }
            // Tax shown with its status, never as a bare amount: "zero-rated
            // export" and "could not work it out" both show no tax.
            q.quotedTaxStatus?.takeIf { it.isNotBlank() }?.let { taxStatus ->
                QuoteField(QuoteRules.taxLabel(q), quoteMoney(q.quotedTaxTotal?.value, currency)) {
                    JytStatusBadge(
                        QuoteRules.taxStatusLabel(taxStatus),
                        when (taxStatus) {
                            "unknown" -> JytBadgeColor.ORANGE
                            "not_applicable" -> JytBadgeColor.NEUTRAL
                            else -> JytBadgeColor.GREEN
                        },
                    )
                }
                q.quotedTaxReason?.takeIf { it.isNotBlank() }?.let { QuoteField("Tax basis", it) }
            }
            QuoteField("Deposit terms", QuoteRules.depositTerms(q))
            QuoteField("Destination", QuoteRules.destination(q))
            QuoteField("Expires", dateTime(q.expiresAt))
            QuoteField("Viewed", (q.viewCount ?: 0).let { if (it == 0) "Not yet" else "$it×" })
            q.partnerNote?.takeIf { it.isNotBlank() }?.let { QuoteField("Your note", it) }

            JytDivider(Modifier.padding(vertical = 2.dp))
            Text("Buyer link", style = JytText.small, color = JytTheme.colors.fgSubtle)
            // The raw token is shown once at mint and only its hash is stored,
            // so no read can rebuild the link — a share button could not work.
            Text(
                "Shown once at mint and not recoverable. Mint a new quote to issue a fresh link.",
                style = JytText.small,
                color = JytTheme.colors.fgBase,
            )

            if (QuoteRules.canRevoke(q)) {
                Spacer(Modifier.size(4.dp))
                JytSecondaryButton(onClick = onRevoke, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                    Text("Withdraw")
                }
            }
        }
    }
}

@Composable
private fun QuoteLinesCard(q: PartnerQuote) {
    val lines = q.lines.orEmpty().sortedBy { it.position ?: Int.MAX_VALUE }
    if (lines.isEmpty()) return
    val currency = q.currencyCode
    JytCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                "Lines · ${QuoteRules.linesSummary(q)}",
                style = JytText.compactSmallPlus,
                color = JytTheme.colors.fgSubtle,
            )
            lines.forEachIndexed { i, line ->
                val qty = line.quantity?.value
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
                    Column(Modifier.weight(1f)) {
                        Text("Line ${i + 1}", style = JytText.small, color = JytTheme.colors.fgBase)
                        Text(
                            listOfNotNull(
                                qty?.let { "Qty ${QuoteRules.plainNumber(it)}" },
                                line.quotedUnitAmount?.value?.let { "${quoteMoney(it, currency)} each" },
                            ).joinToString(" · ").ifEmpty { "—" },
                            style = JytText.small,
                            color = JytTheme.colors.fgSubtle,
                        )
                        line.note?.takeIf { it.isNotBlank() }?.let {
                            Text(it, style = JytText.small, color = JytTheme.colors.fgSubtle)
                        }
                    }
                    Text(
                        quoteMoney(line.quotedSubtotal?.value, currency),
                        style = JytText.small,
                        color = JytTheme.colors.fgBase,
                    )
                }
            }
            q.quotedSubtotal?.value?.let {
                JytDivider()
                QuoteField("Subtotal", quoteMoney(it, currency))
            }
        }
    }
}

private fun paymentTone(status: String?): JytBadgeColor = when (status) {
    "paid" -> JytBadgeColor.GREEN
    // Waived is amber, never green: taking a buyer on account is not money in.
    "waived", "due" -> JytBadgeColor.ORANGE
    "failed" -> JytBadgeColor.RED
    else -> JytBadgeColor.NEUTRAL
}

@Composable
private fun QuotePaymentCard(q: PartnerQuote) {
    val s: PartnerQuotePaymentSchedule? = q.paymentSchedule
    JytCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Payment", style = JytText.h2, color = JytTheme.colors.fgBase, modifier = Modifier.weight(1f))
                Text("Accepted ${dateTime(q.acceptedAt)}", style = JytText.small, color = JytTheme.colors.fgSubtle)
            }
            if (s == null) {
                Text(
                    "This quote was accepted but has no payment schedule. The acceptance did not finish — nothing has been charged.",
                    style = JytText.small,
                    color = JytTheme.colors.fgSubtle,
                )
                return@Column
            }
            val currency = s.currencyCode ?: q.currencyCode
            QuoteField("Total", quoteMoney(s.totalDue?.value, currency))
            PaymentLine(
                label = "Deposit",
                hint = s.depositPct?.value?.let { "${QuoteRules.plainNumber(it)}% up front" },
                amount = quoteMoney(s.depositAmount?.value, currency),
                status = s.depositStatus,
            )
            PaymentLine(
                label = "Balance",
                hint = if (s.balanceStatus == "not_due") "Invoiced when the goods are ready" else null,
                amount = quoteMoney(s.balanceAmount?.value, currency),
                status = s.balanceStatus,
            )
            QuoteField("Collected via", QuoteRules.railLabel(s.rail))
        }
    }
}

@Composable
private fun PaymentLine(label: String, hint: String?, amount: String, status: String?) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f)) {
            Text(label, style = JytText.small, color = JytTheme.colors.fgSubtle)
            hint?.let { Text(it, style = JytText.xsmall, color = JytTheme.colors.fgMuted) }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(amount, style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
            status?.takeIf { it.isNotBlank() }?.let {
                JytStatusBadge(QuoteRules.paymentStatusLabel(it), paymentTone(it))
            }
        }
    }
}

@Composable
private fun QuoteActivityCard(events: List<PartnerQuoteEvent>) {
    JytCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Activity", style = JytText.h2, color = JytTheme.colors.fgBase)
            if (events.isEmpty()) {
                Text(
                    "No activity yet. Quotes minted before activity logging shipped have no history — that is expected, not a gap in this quote.",
                    style = JytText.small,
                    color = JytTheme.colors.fgSubtle,
                )
            }
            events.forEach { e ->
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(e.type ?: "—", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
                        // Shown, not hidden: a quote an admin minted for you
                        // must not look like one you minted yourself.
                        JytStatusBadge(
                            QuoteRules.actorLabel(e.actorType),
                            if (e.actorType == "buyer") JytBadgeColor.BLUE else JytBadgeColor.NEUTRAL,
                        )
                    }
                    e.message?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = JytText.small, color = JytTheme.colors.fgSubtle)
                    }
                    Text(dateTime(e.createdAt), style = JytText.xsmall, color = JytTheme.colors.fgMuted)
                }
            }
        }
    }
}
