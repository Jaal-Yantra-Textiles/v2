package com.jyt.partner.ui

import android.content.Context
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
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
import androidx.compose.ui.draw.scale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.ApiDate
import com.jyt.partner.models.OrderKind
import com.jyt.partner.models.OrdersTab
import com.jyt.partner.models.PartnerRoleRules
import com.jyt.partner.models.PartnerRoleSignals
import com.jyt.partner.models.PartnerOrder
import com.jyt.partner.models.formatDate
import com.jyt.partner.models.moneyLine
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** Medusa's payment / fulfilment status in a seller's words. */
object SalesOrderStatus {
    fun payment(status: String?): Pair<String, BadgeTone>? = when (status) {
        null, "" -> null
        "captured", "completed" -> "Paid" to BadgeTone.DONE
        "partially_captured", "partially_paid" -> "Part paid" to BadgeTone.ACTIVE
        "authorized" -> "Authorised" to BadgeTone.ACTIVE
        "refunded", "partially_refunded" -> "Refunded" to BadgeTone.MUTED
        "canceled" -> "Cancelled" to BadgeTone.MUTED
        else -> "Not paid" to BadgeTone.ACTION
    }

    fun fulfillment(status: String?): Pair<String, BadgeTone>? = when (status) {
        null, "" -> null
        "delivered", "partially_delivered" -> "Delivered" to BadgeTone.DONE
        "shipped", "partially_shipped" -> "Shipped" to BadgeTone.ACTIVE
        "fulfilled", "partially_fulfilled" -> "Packed" to BadgeTone.ACTIVE
        "canceled" -> "Cancelled" to BadgeTone.MUTED
        else -> "To ship" to BadgeTone.ACTION
    }
}

/** Partner web, for the rows the app has no screen for yet (drop-ship). */
private const val PARTNER_WEB = "https://partner.jaalyantra.com"

/**
 * #2948 (founder 2026-12-20): Orders is ONE list (sales, design orders,
 * inventory, drop-ship for other sellers, incoming deliveries, designs not
 * ordered yet) with a Type filter; Requests one switch away. A design is an
 * order, so there is no Designs segment. REQUESTS is web's Orders › "Quotes &
 * requests": my quotes (#1389) and buying requests (#2856), as two sections.
 */
enum class OrdersSegment(val label: String) { ORDERS("Orders"), REQUESTS("Quotes & requests") }

/** The sections inside Quotes & requests — web's sub-switch, same order. */
enum class RequestsSection(val label: String, val tab: OrdersTab) {
    QUOTES("Quotes", OrdersTab.QUOTES),
    BUYING_REQUESTS("Buying requests", OrdersTab.BUYING_REQUESTS),
}

/** Which sections show: by role (#2942), all with "Show all", and always the open one. */
fun visibleRequestSections(
    signals: PartnerRoleSignals?,
    showAll: Boolean,
    current: RequestsSection?,
): List<RequestsSection> = RequestsSection.entries.filter { sec ->
    showAll || sec == current || PartnerRoleRules.ordersTabFits(sec.tab, signals)
}

enum class OrderStatusFilter(val label: String, val query: String?) {
    ANY("Any status", null),
    PENDING("Open", "pending"),
    COMPLETED("Completed", "completed"),
    CANCELED("Cancelled", "canceled"),
}

/** #2942 — the "Show all" switch, remembered on the device. */
object OrdersShowAll {
    private const val PREFS = "jyt_orders"
    private const val KEY = "show_all"
    fun get(context: Context): Boolean =
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY, false)
    fun set(context: Context, value: Boolean) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY, value).apply()
    }
}

/** Which segments show: Orders always; Requests by role (#2942). */
fun visibleOrdersSegments(
    signals: PartnerRoleSignals?,
    showAll: Boolean,
    current: OrdersSegment,
): List<OrdersSegment> = OrdersSegment.entries.filter { seg ->
    showAll || seg == current || when (seg) {
        OrdersSegment.ORDERS -> true
        OrdersSegment.REQUESTS ->
            PartnerRoleRules.ordersTabFits(OrdersTab.QUOTES, signals) ||
                PartnerRoleRules.ordersTabFits(OrdersTab.BUYING_REQUESTS, signals)
    }
}

/**
 * The Orders tab: a switch between every order (one list, see
 * [OrdersSegment]) and Requests — the iOS
 * OrdersHubView counterpart. Which segments and kind chips show follows the
 * partner's role (#2942, [PartnerRoleRules]); "Show all" reveals the rest.
 */
@Composable
fun OrdersHub(
    segment: OrdersSegment,
    onSegment: (OrdersSegment) -> Unit,
    kind: OrderKind?,
    onKind: (OrderKind?) -> Unit,
    onOpenSale: (String) -> Unit,
    onOpenDesignOrder: (String) -> Unit,
    onOpenInventoryOrder: (String) -> Unit,
    onOpenDesign: (String) -> Unit,
    onOpenEnquiry: (String) -> Unit,
    onOpenIncoming: (String) -> Unit = {},
    onOpenQuote: (String) -> Unit = {},
) {
    val context = LocalContext.current
    // Null while loading or after a failed read: everything shows.
    var signals by remember { mutableStateOf(PartnerApi.get(context).cachedRoleSignals()) }
    var showAll by remember { mutableStateOf(OrdersShowAll.get(context)) }
    LaunchedEffect(Unit) {
        try {
            signals = PartnerApi.get(context).roleSignals()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
        }
    }
    val segments = visibleOrdersSegments(signals, showAll, segment)

    Column(Modifier.fillMaxSize()) {
        if (segments.size > 1) {
            SingleChoiceSegmentedButtonRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.sm),
            ) {
                segments.forEachIndexed { i, s ->
                    SegmentedButton(
                        selected = s == segment,
                        onClick = { onSegment(s) },
                        shape = SegmentedButtonDefaults.itemShape(i, segments.size),
                    ) { Text(s.label) }
                }
            }
        }
        if (showAll || PartnerRoleRules.canReveal(signals)) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = JytSpacing.gutter),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("Show all", style = JytText.small, color = JytTheme.colors.fgSubtle)
                Spacer(Modifier.size(8.dp))
                Switch(
                    checked = showAll,
                    onCheckedChange = { showAll = it; OrdersShowAll.set(context, it) },
                    modifier = Modifier.scale(0.8f),
                )
            }
        }
        when (segment) {
            OrdersSegment.ORDERS -> AllOrdersScreen(
                kind, onKind, onOpenSale, onOpenDesignOrder, onOpenInventoryOrder,
                kinds = PartnerRoleRules.visibleOrderKinds(signals, showAll, kind),
                onOpenDesign = onOpenDesign,
                onOpenIncoming = onOpenIncoming,
            )
            OrdersSegment.REQUESTS -> QuotesAndRequests(
                signals = signals,
                showAll = showAll,
                onOpenQuote = onOpenQuote,
                onOpenEnquiry = onOpenEnquiry,
            )
        }
    }
}

/**
 * Orders › Quotes & requests: Quotes and Buying requests as chips, the way
 * web's sub-switch groups them. The first section the role fits opens first.
 */
@Composable
private fun QuotesAndRequests(
    signals: PartnerRoleSignals?,
    showAll: Boolean,
    onOpenQuote: (String) -> Unit,
    onOpenEnquiry: (String) -> Unit,
) {
    var picked by rememberSaveable { mutableStateOf<RequestsSection?>(null) }
    val sections = visibleRequestSections(signals, showAll, picked)
    val section = picked?.takeIf { it in sections } ?: sections.firstOrNull() ?: RequestsSection.QUOTES

    Column(Modifier.fillMaxSize()) {
        if (sections.size > 1) {
            LazyRow(
                contentPadding = PaddingValues(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                items(sections, key = { it.name }) { s ->
                    FilterChip(selected = s == section, onClick = { picked = s }, label = { Text(s.label) })
                }
            }
        }
        when (section) {
            RequestsSection.QUOTES -> QuotesScreen(onOpenQuote = onOpenQuote)
            RequestsSection.BUYING_REQUESTS -> EnquiriesScreen(onOpenEnquiry = onOpenEnquiry)
        }
    }
}

/**
 * Every order the partner has, unfiltered by default: sales from their store,
 * design work orders and inventory orders, newest first. Chips narrow by kind,
 * the menu by status; both are asked of the server.
 */
@Composable
fun AllOrdersScreen(
    kind: OrderKind?,
    onKind: (OrderKind?) -> Unit,
    onOpenSale: (String) -> Unit,
    onOpenDesignOrder: (String) -> Unit,
    onOpenInventoryOrder: (String) -> Unit,
    /** The kind chips to offer (#2942); every kind unless the role hides some. */
    kinds: List<OrderKind> = OrderKind.entries,
    onOpenDesign: (String) -> Unit = {},
    onOpenIncoming: (String) -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var status by rememberSaveable { mutableStateOf(OrderStatusFilter.ANY) }
    var orders by remember { mutableStateOf<List<PartnerOrder>>(emptyList()) }
    var count by remember { mutableStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var appending by remember { mutableStateOf(false) }
    var refreshing by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var seq by remember { mutableStateOf(0) }
    var statusMenu by remember { mutableStateOf(false) }

    suspend fun page(offset: Int) = PartnerApi.get(context).orders(
        kind = kind?.query ?: "all",
        limit = ORDERS_PAGE,
        offset = offset,
        status = status.query,
        extras = true,
    )

    suspend fun load() {
        val mine = ++seq
        loading = orders.isEmpty()
        try {
            val p = page(0)
            if (mine != seq) return
            orders = p.orders
            count = p.count
            errorText = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (mine == seq) errorText = e.message ?: "Couldn't load your orders."
        } finally {
            if (mine == seq) loading = false
        }
    }

    fun loadMore() {
        if (appending || orders.size >= count) return
        val mine = seq
        appending = true
        scope.launch {
            try {
                val p = page(orders.size)
                if (mine == seq) orders = orders + p.orders
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
            } finally {
                appending = false
            }
        }
    }

    LaunchedEffect(kind, status) {
        orders = emptyList()
        load()
    }

    val uriHandler = LocalUriHandler.current
    fun open(o: PartnerOrder) = when (o.kind) {
        OrderKind.RETAIL -> onOpenSale(o.id)
        OrderKind.DESIGN -> if (o.isDesignDraft) onOpenDesign(o.id) else onOpenDesignOrder(o.id)
        OrderKind.INVENTORY -> o.inventoryOrders?.firstOrNull()?.id?.let(onOpenInventoryOrder) ?: Unit
        OrderKind.INCOMING -> onOpenIncoming(o.id)
        // No drop-ship screen in the app yet: open it on partner web.
        OrderKind.SHIP_FOR_SELLERS -> {
            runCatching { uriHandler.openUri(PARTNER_WEB + (o.link ?: "/orders/ship-for-sellers")) }
            Unit
        }
    }

    Column(Modifier.fillMaxSize()) {
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            item("all") { FilterChip(selected = kind == null, onClick = { onKind(null) }, label = { Text("All") }) }
            items(kinds, key = { it.name }) { k ->
                FilterChip(selected = kind == k, onClick = { onKind(k) }, label = { Text(k.filterLabel) })
            }
            item("status") {
                Box {
                    FilterChip(
                        selected = status != OrderStatusFilter.ANY,
                        onClick = { statusMenu = true },
                        label = { Text(status.label + " ▾") },
                    )
                    DropdownMenu(expanded = statusMenu, onDismissRequest = { statusMenu = false }) {
                        OrderStatusFilter.entries.forEach { f ->
                            DropdownMenuItem(text = { Text(f.label) }, onClick = { status = f; statusMenu = false })
                        }
                    }
                }
            }
        }
        Refreshable(
            refreshing = refreshing,
            onRefresh = { scope.launch { refreshing = true; load(); refreshing = false } },
        ) {
            when {
                errorText != null && orders.isEmpty() -> ErrorState("Couldn't load your orders", errorText.orEmpty()) {
                    scope.launch { load() }
                }
                orders.isEmpty() && loading -> ListSkeleton()
                orders.isEmpty() -> EmptyState(
                    icon = Icons.Filled.ReceiptLong,
                    title = if (kind == null && status == OrderStatusFilter.ANY) "No orders yet" else "Nothing here",
                    subtitle = if (kind == null && status == OrderStatusFilter.ANY)
                        "Sales from your store, design work and inventory orders all show up here."
                    else "Try another filter.",
                )
                else -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 12.dp)) {
                    item("count") {
                        JytGroupLabel("$count order${if (count == 1) "" else "s"}")
                    }
                    items(orders, key = { it.kind.name + it.id }) { o ->
                        UnifiedOrderRow(o) { open(o) }
                    }
                    if (orders.size < count) {
                        item("more") {
                            LaunchedEffect(orders.size) { loadMore() }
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

private const val ORDERS_PAGE = 30

@Composable
private fun UnifiedOrderRow(order: PartnerOrder, onClick: () -> Unit) {
    val kind = order.kind
    val firstDesign = order.designs?.firstOrNull()
    val firstItem = order.items?.firstOrNull()
    val title = when (kind) {
        OrderKind.RETAIL -> order.customer?.displayName ?: order.email ?: "Store order"
        OrderKind.DESIGN -> firstDesign?.name ?: "Design order"
        OrderKind.INVENTORY -> firstItem?.title ?: "Inventory order"
        OrderKind.SHIP_FOR_SELLERS -> "Ship for a seller"
        OrderKind.INCOMING -> "Incoming delivery"
    }.let { fallback ->
        // The rows that are not orders say what they are themselves (#2948).
        if (order.displayId == null && !order.title.isNullOrBlank()) order.title else fallback
    }
    JytCard(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 5.dp),
    ) {
        Row(
            Modifier.padding(12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.Top,
        ) {
            when {
                firstDesign != null -> DesignThumb(firstDesign.name, firstDesign.thumbnail, 44)
                firstItem?.thumbnail != null -> DesignThumb(firstItem.title, firstItem.thumbnail, 44)
                else -> Box(Modifier.size(44.dp), contentAlignment = Alignment.Center) {
                    Icon(
                        if (kind == OrderKind.INVENTORY) Icons.Filled.Inventory2 else Icons.Filled.ReceiptLong,
                        contentDescription = null,
                        tint = JytTheme.colors.fgMuted,
                    )
                }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    order.displayId?.let { number ->
                        Text(
                            "#$number",
                            style = JytText.small,
                            color = JytTheme.colors.fgSubtle,
                        )
                        Spacer(Modifier.size(6.dp))
                    }
                    Text(
                        title,
                        style = JytText.compactMediumPlus,
                        color = JytTheme.colors.fgBase,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    // Rows that are not orders carry no money (#2948).
                    if (order.displayId != null) {
                        val money = order.moneyLine
                        Column(horizontalAlignment = Alignment.End) {
                            Text(money.rowValue, style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase, maxLines = 1)
                            // A price needs no label; pay that is not the price does.
                            if (money.label != "Total") {
                                Text(money.label, style = JytText.small, color = JytTheme.colors.fgSubtle, maxLines = 1)
                            }
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    StatusBadge(kind.label, BadgeTone.MUTED)
                    when {
                        order.status == "canceled" -> StatusBadge("Cancelled", BadgeTone.MUTED)
                        order.status == "draft" -> StatusBadge("Draft", BadgeTone.ACTION)
                        kind == OrderKind.RETAIL -> {
                            SalesOrderStatus.payment(order.paymentStatus)?.let { StatusBadge(it.first, it.second) }
                            SalesOrderStatus.fulfillment(order.fulfillmentStatus)?.let { StatusBadge(it.first, it.second) }
                        }
                        else -> order.workStatus?.let { WorkStatusBadge(it) }
                    }
                }
                val sub = listOfNotNull(
                    order.shippingAddress?.place,
                    formatDate(ApiDate.parse(order.createdAt)),
                ).joinToString(" · ")
                Text(sub, style = JytText.small, color = JytTheme.colors.fgSubtle, maxLines = 1)
            }
        }
    }
}

/** One store sale: who, where, what and the money. Read-only for now. */
@Composable
fun SalesOrderDetailScreen(orderId: String) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var order by remember { mutableStateOf<PartnerOrder?>(null) }
    var errorText by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        try {
            order = PartnerApi.get(context).order(orderId)
            errorText = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            errorText = e.message ?: "Couldn't load this order."
        }
    }
    LaunchedEffect(orderId) { load() }

    val o = order
    when {
        o == null && errorText != null -> ErrorState("Couldn't load this order", errorText.orEmpty()) { scope.launch { load() } }
        o == null -> ListSkeleton(rows = 4, thumb = false)
        else -> Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.md),
            verticalArrangement = Arrangement.spacedBy(JytSpacing.md),
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                if (o.status == "canceled") StatusBadge("Cancelled", BadgeTone.MUTED)
                SalesOrderStatus.payment(o.paymentStatus)?.let { StatusBadge(it.first, it.second) }
                SalesOrderStatus.fulfillment(o.fulfillmentStatus)?.let { StatusBadge(it.first, it.second) }
                Spacer(Modifier.weight(1f))
                Text(formatDate(ApiDate.parse(o.createdAt)), style = JytText.small, color = JytTheme.colors.fgSubtle)
            }

            JytCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Customer", style = JytText.compactSmallPlus, color = JytTheme.colors.fgSubtle)
                    o.customer?.companyName?.takeIf { it.isNotBlank() }?.let { DetailLine("Business", it) }
                    (o.customer?.displayName)?.let { DetailLine("Name", it) }
                    (o.email ?: o.customer?.email)?.let { DetailLine("Email", it) }
                    (o.customer?.phone ?: o.shippingAddress?.phone)?.let { DetailLine("Phone", it) }
                }
            }

            o.shippingAddress?.takeIf { it.lines.isNotEmpty() }?.let { a ->
                JytCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("Ship to", style = JytText.compactSmallPlus, color = JytTheme.colors.fgSubtle)
                        a.name?.let { Text(it, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase) }
                        a.lines.forEach { Text(it, style = JytText.small, color = JytTheme.colors.fgBase) }
                    }
                }
            }

            JytCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("Items", style = JytText.compactSmallPlus, color = JytTheme.colors.fgSubtle)
                    o.items.orEmpty().forEach { line ->
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                            DesignThumb(line.title, line.thumbnail, 40)
                            Column(Modifier.weight(1f)) {
                                Text(line.title ?: "Item", style = JytText.small, color = JytTheme.colors.fgBase, maxLines = 2)
                                val sub = listOfNotNull(line.subtitle?.takeIf { it.isNotBlank() }, "Qty ${line.quantity}").joinToString(" · ")
                                Text(sub, style = JytText.small, color = JytTheme.colors.fgSubtle)
                            }
                            Text(formatCurrency(line.total, o.currencyCode), style = JytText.small, color = JytTheme.colors.fgBase)
                        }
                    }
                }
            }

            JytCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("Payment", style = JytText.compactSmallPlus, color = JytTheme.colors.fgSubtle)
                    o.subtotal?.let { DetailLine("Items", formatCurrency(it, o.currencyCode)) }
                    o.shippingTotal?.takeIf { it > 0 }?.let { DetailLine("Shipping", formatCurrency(it, o.currencyCode)) }
                    o.discountTotal?.takeIf { it > 0 }?.let { DetailLine("Discount", "−" + formatCurrency(it, o.currencyCode)) }
                    o.taxTotal?.takeIf { it > 0 }?.let { DetailLine("Tax", formatCurrency(it, o.currencyCode)) }
                    DetailLine("Total", formatCurrency(o.total, o.currencyCode))
                }
            }
            Text(
                "Payment links and shipping for store sales are on partner web for now.",
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
            )
        }
    }
}

@Composable
private fun DetailLine(label: String, value: String) {
    Row(Modifier.fillMaxWidth()) {
        Text(label, style = JytText.small, color = JytTheme.colors.fgSubtle)
        Spacer(Modifier.weight(1f))
        Text(value, style = JytText.small, color = JytTheme.colors.fgBase)
    }
}
