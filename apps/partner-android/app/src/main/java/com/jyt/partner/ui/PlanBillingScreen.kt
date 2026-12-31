package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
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
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.BillingText
import com.jyt.partner.models.PartnerBill
import com.jyt.partner.models.PartnerBillingOffer
import com.jyt.partner.models.PartnerSubscription
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.launch

/** Where a partner changes plan: the web portal (payment checkout lives there). */
const val PLAN_PAGE_URL = "https://partner.jaalyantra.com/settings/plan"

/**
 * #2732 — the partner's plan, offers and monthly bills, the same as the web
 * portal's Settings → Plan. A bill is paid through its PayU link, which opens
 * in the browser; changing plan also happens on the web.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlanBillingScreen(onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val uri = LocalUriHandler.current

    var subscription by remember { mutableStateOf<PartnerSubscription?>(null) }
    var bills by remember { mutableStateOf<List<PartnerBill>>(emptyList()) }
    var offers by remember { mutableStateOf<List<PartnerBillingOffer>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var pulling by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        try {
            val api = PartnerApi.get(context)
            subscription = api.subscription().subscription
            val billing = api.billing()
            bills = billing.bills
            offers = billing.offers.filter { it.status == "active" }
            errorText = null
        } catch (e: Exception) {
            errorText = e.message ?: "Something went wrong."
        }
        loading = false
    }

    LaunchedEffect(Unit) { load() }

    Scaffold(
        topBar = {
            JytTopBar(
                title = { Text("Plan & billing") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            when {
                loading -> ListSkeleton(rows = 3, thumb = false)
                errorText != null && bills.isEmpty() && subscription == null -> ErrorState(
                    title = "Could not load your bills.",
                    message = errorText ?: "",
                ) { scope.launch { loading = true; load() } }
                else -> Refreshable(
                    refreshing = pulling,
                    onRefresh = { scope.launch { pulling = true; load(); pulling = false } },
                ) {
                    LazyColumn(
                        contentPadding = PaddingValues(vertical = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        item { PlanCard(subscription) { uri.openUri(PLAN_PAGE_URL) } }
                        if (offers.isNotEmpty()) item {
                            OffersCard(offers, bills.firstOrNull()?.currencyCode ?: subscription?.plan?.currencyCode)
                        }
                        if (bills.isEmpty()) {
                            item {
                                EmptyState(
                                    icon = Icons.Filled.ReceiptLong,
                                    title = "No bills yet",
                                    subtitle = "On a paid plan you get one bill on the 1st for the month before.",
                                )
                            }
                        } else {
                            items(bills, key = { it.id }) { bill -> BillCard(bill) { uri.openUri(it) } }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PlanCard(subscription: PartnerSubscription?, onChangePlan: () -> Unit) {
    SectionCard("Your plan") {
        val plan = subscription?.plan
        if (plan == null) {
            Text("No plan", style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(plan.name, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
                Text(
                    if (plan.price == 0.0) "Free"
                    else "${formatCurrency(plan.price, plan.currencyCode)}/${BillingText.interval(plan.interval)}",
                    style = JytText.compactMediumPlus,
                    color = JytTheme.colors.fgBase,
                )
            }
            BillingText.dayMonth(subscription.currentPeriodEnd)?.let {
                Text("Renews $it", style = JytText.compactSmall, color = JytTheme.colors.fgSubtle)
            }
        }
        Text(
            "To change your plan, open Settings → Plan on partner.jaalyantra.com.",
            style = JytText.compactSmall,
            color = JytTheme.colors.fgSubtle,
            modifier = Modifier.padding(top = 8.dp),
        )
        JytSecondaryButton(onClick = onChangePlan, modifier = Modifier.padding(top = 8.dp)) {
            Text("Open plans on the web")
        }
    }
}

/** An offer names no currency; it comes off a bill, so it is in the bill's. */
@Composable
private fun OffersCard(offers: List<PartnerBillingOffer>, currency: String?) {
    SectionCard("Your offers") {
        offers.forEach { o ->
            Column(Modifier.padding(vertical = 4.dp)) {
                Text(
                    BillingText.offer(o) { formatCurrency(it, currency) },
                    style = JytText.compactSmallPlus,
                    color = JytTheme.colors.fgBase,
                )
                if (o.reason.isNotBlank()) {
                    Text(o.reason, style = JytText.compactSmall, color = JytTheme.colors.fgSubtle)
                }
            }
        }
    }
}

@Composable
private fun BillCard(bill: PartnerBill, onPay: (String) -> Unit) {
    val money = { v: Double -> formatCurrency(v, bill.currencyCode) }
    SectionCard(
        BillingText.month(bill.periodStart),
        action = {
            JytStatusBadge(
                if (bill.isOpen) "To pay" else "Paid",
                if (bill.isOpen) JytBadgeColor.ORANGE else JytBadgeColor.GREEN,
            )
        },
    ) {
        bill.lines.forEach { l ->
            LineRow(l.label, (if (l.type == "discount") "− " else "") + money(l.amount))
        }
        LineRow("Total", money(bill.total), strong = true)
        if (bill.deductedAmount > 0) {
            LineRow("Taken from what JYT owed you", "− " + money(bill.deductedAmount))
        }
        LineRow(if (bill.isOpen) "To pay" else "Paid", money(bill.amountDue), strong = true)
        val pay = bill.payUrl
        if (bill.isOpen && pay != null) {
            JytPrimaryButton(onClick = { onPay(pay) }, modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
                Text("Pay ${money(bill.amountDue)}")
            }
            BillingText.dueDate(bill.sentAt)?.let {
                Text(
                    "Due $it. Paid by bank? Reply to the bill email with the reference.",
                    style = JytText.compactSmall,
                    color = JytTheme.colors.fgSubtle,
                    modifier = Modifier.padding(top = 6.dp),
                )
            }
        }
        if (!bill.isOpen) {
            BillingText.dayMonth(bill.paidAt)?.let {
                Text("Paid on $it", style = JytText.compactSmall, color = JytTheme.colors.fgSubtle)
            }
        }
    }
}

@Composable
private fun LineRow(label: String, amount: String, strong: Boolean = false) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.Top,
    ) {
        val style = if (strong) JytText.compactSmallPlus else JytText.compactSmall
        val color = if (strong) JytTheme.colors.fgBase else JytTheme.colors.fgSubtle
        Text(label, style = style, color = color, modifier = Modifier.weight(1f).padding(end = 12.dp))
        Text(amount, style = style, color = color)
    }
}
