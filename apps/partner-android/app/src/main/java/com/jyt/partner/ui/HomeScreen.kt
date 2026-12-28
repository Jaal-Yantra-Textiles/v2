package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.AddBox
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.IconButton
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.HomeRules
import com.jyt.partner.models.PartnerStoresResponse
import com.jyt.partner.models.StartStep
import com.jyt.partner.models.StoreProduct
import com.jyt.partner.models.formatMoney
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

/** What Home shows. Each count is null when its call failed: one slow list
 *  must not blank the whole page. */
data class HomeData(
    val greeting: String?,
    val workspaceType: String?,
    val isVerified: Boolean,
    val store: PartnerStoresResponse.StoreSummary?,
    val products: List<StoreProduct>,
    val productCount: Int?,
    val designOrderCount: Int?,
    val inventoryOrderCount: Int?,
    val taskCount: Int?,
    val folderCount: Int?,
    /** The partner, for remembering the finished checklist. */
    val partnerId: String? = null,
    /** The store call answered (with or without a store). */
    val storeKnown: Boolean = true,
    /**
     * Every input the Getting started card reads actually loaded. A failed or
     * cancelled call is UNKNOWN, not "not done": treating it as "no store /
     * not verified" made the card flash up and vanish (2026-12-19).
     */
    val checklistKnown: Boolean = true,
) {
    /** A reload that partly failed keeps what the last good load knew. */
    fun keepingKnown(old: HomeData?): HomeData {
        if (old == null) return this
        var merged = this
        if (!checklistKnown && old.checklistKnown) {
            merged = merged.copy(
                isVerified = old.isVerified,
                store = old.store,
                products = old.products,
                productCount = old.productCount,
                storeKnown = true,
                checklistKnown = true,
                greeting = merged.greeting ?: old.greeting,
            )
        }
        return merged.copy(
            productCount = merged.productCount ?: old.productCount,
            designOrderCount = merged.designOrderCount ?: old.designOrderCount,
            inventoryOrderCount = merged.inventoryOrderCount ?: old.inventoryOrderCount,
            taskCount = merged.taskCount ?: old.taskCount,
            folderCount = merged.folderCount ?: old.folderCount,
            partnerId = merged.partnerId ?: old.partnerId,
        )
    }
}

/**
 * runCatching that lets cancellation through. Plain runCatching swallows the
 * CancellationException of a cancelled Home load, so the load "finished" with
 * every call failed and wrote that as the truth.
 */
private suspend fun <T> attempt(block: suspend () -> T): T? =
    try {
        block()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }

/** Load everything Home needs, side by side. */
suspend fun loadHome(api: PartnerApi, workspaceType: String?): HomeData = coroutineScope {
    val individual = workspaceType == "individual"
    val details = async { attempt { api.partnerDetails() } }
    // null = the call failed; empty = it answered "no store".
    val stores = async { if (individual) emptyList() else attempt { api.partnerStores() } }
    val designOrders = async { if (individual) null else attempt { api.orders(kind = "design", limit = 1).count } }
    val inventory = async { if (individual) null else attempt { api.inventoryOrders(limit = 1).count } }
    val tasks = async { if (!individual) null else attempt { api.assignedTasks().count } }
    val folders = async { if (!individual) null else attempt { api.sharedFolders().sharedFolders.size } }
    val storeList = stores.await()
    val store = storeList?.firstOrNull()
    val products = store?.let { s -> attempt { api.storeProducts(s.id) } }
    val d = details.await()
    HomeData(
        greeting = HomeRules.greetingName(store?.name, d?.businessName, d?.name),
        workspaceType = d?.workspaceType ?: workspaceType,
        isVerified = d?.isVerified ?: false,
        store = store,
        products = products?.newestFirst.orEmpty(),
        productCount = products?.let { maxOf(it.count, it.products.size) } ?: if (storeList?.isEmpty() == true) 0 else null,
        designOrderCount = designOrders.await(),
        inventoryOrderCount = inventory.await(),
        taskCount = tasks.await(),
        folderCount = folders.await(),
        partnerId = d?.id,
        storeKnown = storeList != null,
        checklistKnown = d != null && storeList != null && (store == null || products != null),
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    workspaceType: String?,
    /** Bumped by the parent after an action (a new product) to reload. */
    refreshKey: Int,
    onOpenDesignOrders: () -> Unit,
    onOpenDesigns: () -> Unit,
    onOpenInventory: () -> Unit,
    onOpenProducts: () -> Unit,
    onOpenTasks: () -> Unit,
    onOpenFolders: () -> Unit,
    /** #2909 — an album JYT asked about (spinning + ₹ per piece). */
    onOpenAlbumReview: (String) -> Unit = {},
    onCreateStore: () -> Unit,
    onAddProduct: () -> Unit,
    /** The ask bar: open the Assistant with this question (empty = just open it). */
    onAsk: (String) -> Unit = {},
    /** #3041 — a "Waiting on you" row: open the thing itself. */
    onOpenTarget: (com.jyt.partner.models.AppTarget) -> Unit = {},
    onSeeAllAsks: () -> Unit = {},
    onOpenNotifications: () -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var data by remember { mutableStateOf<HomeData?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    // Pull-to-refresh also reloads the albums card.
    var reloads by remember { mutableStateOf(0) }

    suspend fun load() {
        try {
            val next = loadHome(PartnerApi.get(context), workspaceType).keepingKnown(data)
            data = next
            error = null
            // Once every step is done the card is gone for good on this phone,
            // even if a later load can't confirm it.
            if (next.checklistKnown) {
                val steps = HomeRules.startSteps(next.workspaceType, next.isVerified, next.store != null, next.productCount ?: 0)
                if (!HomeRules.showChecklist(steps)) HomeRules.dismissChecklist(context, next.partnerId)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (data == null) error = e.message ?: "Couldn't load your home page."
        }
    }

    LaunchedEffect(refreshKey) { load() }

    val d = data
    when {
        d == null && error != null -> ErrorState("Couldn't load your home page", error.orEmpty()) {
            scope.launch { load() }
        }
        d == null -> ListSkeleton(rows = 4, thumb = false)
        else -> PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = { scope.launch { refreshing = true; reloads++; load(); refreshing = false } },
            modifier = Modifier.fillMaxSize(),
        ) {
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.md),
                verticalArrangement = Arrangement.spacedBy(JytSpacing.lg),
            ) {
                // One heading, then the Assistant as a search bar, then the rest
                // (same as partner web's Home, 2026-12-19).
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Dashboard", style = JytText.h1, color = JytTheme.colors.fgBase)
                        Text(
                            d.greeting?.let { "Welcome, $it" } ?: "Welcome",
                            style = JytText.small,
                            color = JytTheme.colors.fgSubtle,
                        )
                    }
                    NotificationsBell(refreshKey = refreshKey + reloads, onClick = onOpenNotifications)
                }
                AskBar(onAsk)

                // #3041 — what this partner has to do, first.
                AsksHomeCard(refreshKey = refreshKey + reloads, onOpen = onOpenTarget, onSeeAll = onSeeAllAsks)

                // Photos JYT asked about come first: they are waiting on this partner.
                AlbumReviewsHomeCard(refreshKey = refreshKey + reloads, onOpen = onOpenAlbumReview)

                val steps = HomeRules.startSteps(d.workspaceType, d.isVerified, d.store != null, d.productCount ?: 0)
                if (d.checklistKnown && HomeRules.showChecklist(steps) &&
                    !HomeRules.checklistDismissed(context, d.partnerId)
                ) {
                    GettingStartedCards(steps) { key ->
                        when (key) {
                            StartStep.Key.STORE -> onCreateStore()
                            StartStep.Key.FIRST_PRODUCT -> if (d.store != null) onAddProduct() else onCreateStore()
                            else -> Unit
                        }
                    }
                }

                if (d.workspaceType == "individual") {
                    Row(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                        CountTile("Tasks", d.taskCount, Modifier.weight(1f), onOpenTasks)
                        CountTile("Folders", d.folderCount, Modifier.weight(1f), onOpenFolders)
                    }
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                        CountTile("Design orders", d.designOrderCount, Modifier.weight(1f), onOpenDesignOrders)
                        CountTile("Inventory orders", d.inventoryOrderCount, Modifier.weight(1f), onOpenInventory)
                        CountTile("Products", d.productCount, Modifier.weight(1f), onOpenProducts)
                    }
                    JytCard(modifier = Modifier.fillMaxWidth(), onClick = onOpenDesigns) {
                        JytListRow(title = "Designs", subtitle = "Your designs and production runs")
                    }

                    JytSectionHeading("Your products", action = if (d.products.isNotEmpty()) {
                        { JytTextButton(onClick = onOpenProducts) { Text("See all") } }
                    } else null)
                    when {
                        d.store == null && !d.storeKnown -> JytCard(Modifier.fillMaxWidth()) {
                            EmptyCardBody(
                                title = "Couldn't load your store",
                                subtitle = "Pull down to try again.",
                                action = null,
                                onAction = {},
                            )
                        }
                        d.store == null -> JytCard(Modifier.fillMaxWidth()) {
                            EmptyCardBody(
                                title = "No store yet",
                                subtitle = "Set up your store to start adding products.",
                                action = "Set up your store",
                                onAction = onCreateStore,
                            )
                        }
                        d.products.isEmpty() -> JytCard(Modifier.fillMaxWidth()) {
                            EmptyCardBody(
                                title = if (d.productCount == null) "Couldn't load your products" else "No products yet",
                                subtitle = "Add a name, a price and a photo. It goes live in your store.",
                                action = "Add a product",
                                onAction = onAddProduct,
                            )
                        }
                        else -> JytCard(Modifier.fillMaxWidth()) {
                            d.products.take(3).forEachIndexed { i, p ->
                                if (i > 0) JytDivider()
                                ProductRow(p, d.store?.defaultCurrency)
                            }
                        }
                    }
                }
                Spacer(Modifier.height(JytSpacing.xl))
            }
        }
    }
}

/** Home's search bar: it is the Assistant. Enter (or the arrow) asks. */
@Composable
private fun AskBar(onAsk: (String) -> Unit) {
    var text by rememberSaveable { mutableStateOf("") }
    // The bar lets go of focus (and the keyboard) when it asks and when Home
    // goes away, so coming back to Home never finds it still focused.
    val focusManager = LocalFocusManager.current
    DisposableEffect(Unit) { onDispose { focusManager.clearFocus() } }
    fun submit() {
        focusManager.clearFocus()
        onAsk(text.trim())
        text = ""
    }
    JytTextField(
        value = text,
        onValueChange = { text = it },
        placeholder = { Text("Ask anything: an order, a payment, a design…") },
        leadingIcon = { Icon(Icons.Filled.AutoAwesome, contentDescription = null, tint = JytTheme.colors.fgSubtle) },
        trailingIcon = {
            IconButton(onClick = { submit() }) {
                Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Ask the assistant", tint = JytTheme.colors.fgBase)
            }
        },
        singleLine = true,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { submit() }),
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = "Ask the assistant" },
    )
}

/**
 * Getting started as one card per step, side by side (swipe for more):
 * partner web's step cards in a phone's shape. A done step shows Done; a
 * step with something to do is tappable.
 */
@Composable
private fun GettingStartedCards(steps: List<StartStep>, onStep: (StartStep.Key) -> Unit) {
    val done = steps.count { it.done }
    Column(verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Getting started", style = JytText.h3, color = JytTheme.colors.fgBase, modifier = Modifier.weight(1f))
            JytBadge("$done/${steps.size}")
        }
        LazyRow(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
            itemsIndexed(steps, key = { _, s -> s.key.name }) { i, step ->
                val tappable = !step.done && (step.key == StartStep.Key.STORE || step.key == StartStep.Key.FIRST_PRODUCT)
                JytCard(
                    modifier = Modifier.width(200.dp),
                    onClick = if (tappable) ({ onStep(step.key) }) else null,
                ) {
                    Box(
                        Modifier.fillMaxWidth().height(72.dp).background(JytTheme.colors.bgSubtle),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            stepIcon(step.key),
                            contentDescription = null,
                            tint = if (step.done) JytTheme.colors.tagGreen.icon else JytTheme.colors.fgMuted,
                            modifier = Modifier.size(28.dp),
                        )
                    }
                    Column(Modifier.padding(JytSpacing.md), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Step ${i + 1}", style = JytText.compactXsmall, color = JytTheme.colors.fgSubtle, modifier = Modifier.weight(1f))
                            if (step.done) JytBadge("Done", JytBadgeColor.GREEN)
                        }
                        Text(step.title, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase, maxLines = 2)
                        Text(
                            when {
                                step.done -> "All set."
                                step.key == StartStep.Key.VERIFY -> "JYT checks your details. Nothing to do here."
                                tappable -> "Tap to start."
                                else -> ""
                            },
                            style = JytText.compactXsmall,
                            color = JytTheme.colors.fgSubtle,
                            maxLines = 2,
                        )
                    }
                }
            }
        }
    }
}

private fun stepIcon(key: StartStep.Key) = when (key) {
    StartStep.Key.ACCOUNT -> Icons.Filled.Person
    StartStep.Key.STORE -> Icons.Filled.Storefront
    StartStep.Key.VERIFY -> Icons.Filled.VerifiedUser
    StartStep.Key.FIRST_PRODUCT -> Icons.Filled.AddBox
}

@Composable
private fun CountTile(label: String, count: Int?, modifier: Modifier, onClick: () -> Unit) {
    JytCard(modifier = modifier, onClick = onClick) {
        Column(Modifier.padding(JytSpacing.md)) {
            Text(count?.toString() ?: "–", style = JytText.h1, color = JytTheme.colors.fgBase)
            Text(label, style = JytText.compactXsmall, color = JytTheme.colors.fgSubtle, maxLines = 2)
        }
    }
}

@Composable
private fun EmptyCardBody(title: String, subtitle: String, action: String?, onAction: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(JytSpacing.cardPadding),
        verticalArrangement = Arrangement.spacedBy(JytSpacing.sm),
    ) {
        Icon(Icons.Filled.Storefront, contentDescription = null, tint = JytTheme.colors.fgMuted)
        Text(title, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
        Text(subtitle, style = JytText.small, color = JytTheme.colors.fgSubtle)
        if (action != null) JytSecondaryButton(onClick = onAction) { Text(action) }
    }
}

/** One product: photo, name, price, and whether it is live. Shared with the
 *  Products list. */
@Composable
fun ProductRow(product: StoreProduct, currencyCode: String?, onClick: (() -> Unit)? = null) {
    val price = product.fromPrice(currencyCode)?.let { formatMoney(it.amount, it.currencyCode) }
    val subtitle = listOfNotNull(
        price?.let { if (product.variants.size > 1) "from $it" else it },
        product.variantLine.ifEmpty { null },
    ).joinToString(" · ")
    JytListRow(
        title = product.title ?: "Untitled product",
        subtitle = subtitle.ifEmpty { null },
        leading = { DesignThumb(product.title, product.thumbnail) },
        trailing = {
            JytStatusBadge(
                label = product.statusLabel,
                color = when (product.status) {
                    "published" -> JytBadgeColor.GREEN
                    "proposed" -> JytBadgeColor.ORANGE
                    "rejected" -> JytBadgeColor.RED
                    else -> JytBadgeColor.NEUTRAL
                },
            )
        },
        onClick = onClick,
    )
}
