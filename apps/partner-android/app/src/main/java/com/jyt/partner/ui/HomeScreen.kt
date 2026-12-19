package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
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
)

/** Load everything Home needs, side by side. */
suspend fun loadHome(api: PartnerApi, workspaceType: String?): HomeData = coroutineScope {
    val individual = workspaceType == "individual"
    val details = async { runCatching { api.partnerDetails() }.getOrNull() }
    val stores = async { if (individual) emptyList() else runCatching { api.partnerStores() }.getOrDefault(emptyList()) }
    val designOrders = async { if (individual) null else runCatching { api.orders(kind = "design", limit = 1).count }.getOrNull() }
    val inventory = async { if (individual) null else runCatching { api.inventoryOrders(limit = 1).count }.getOrNull() }
    val tasks = async { if (!individual) null else runCatching { api.assignedTasks().count }.getOrNull() }
    val folders = async { if (!individual) null else runCatching { api.sharedFolders().sharedFolders.size }.getOrNull() }
    val store = stores.await().firstOrNull()
    val products = store?.let { s -> runCatching { api.storeProducts(s.id) }.getOrNull() }
    val d = details.await()
    HomeData(
        greeting = HomeRules.greetingName(store?.name, d?.businessName, d?.name),
        workspaceType = d?.workspaceType ?: workspaceType,
        isVerified = d?.isVerified ?: false,
        store = store,
        products = products?.newestFirst.orEmpty(),
        productCount = products?.let { maxOf(it.count, it.products.size) } ?: if (store == null) 0 else null,
        designOrderCount = designOrders.await(),
        inventoryOrderCount = inventory.await(),
        taskCount = tasks.await(),
        folderCount = folders.await(),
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
            data = loadHome(PartnerApi.get(context), workspaceType)
            error = null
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
                Column {
                    Text("Welcome", style = JytText.small, color = JytTheme.colors.fgSubtle)
                    Text(d.greeting ?: "Your workspace", style = JytText.h1, color = JytTheme.colors.fgBase)
                }

                // Photos JYT asked about come first: they are waiting on this partner.
                AlbumReviewsHomeCard(refreshKey = refreshKey + reloads, onOpen = onOpenAlbumReview)

                val steps = HomeRules.startSteps(d.workspaceType, d.isVerified, d.store != null, d.productCount ?: 0)
                if (HomeRules.showChecklist(steps)) {
                    GettingStartedCard(steps) { key ->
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

@Composable
private fun GettingStartedCard(steps: List<StartStep>, onStep: (StartStep.Key) -> Unit) {
    val done = steps.count { it.done }
    JytCard(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().padding(start = JytSpacing.cardPadding, end = JytSpacing.cardPadding, top = JytSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Getting started", style = JytText.h3, color = JytTheme.colors.fgBase, modifier = Modifier.weight(1f))
            JytBadge("$done/${steps.size}")
        }
        steps.forEach { step ->
            val tappable = !step.done && (step.key == StartStep.Key.STORE || step.key == StartStep.Key.FIRST_PRODUCT)
            JytListRow(
                title = step.title,
                subtitle = if (!step.done && step.key == StartStep.Key.VERIFY) "JYT checks your details. Nothing to do here." else null,
                leading = {
                    Icon(
                        if (step.done) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
                        contentDescription = if (step.done) "Done" else "To do",
                        tint = if (step.done) JytTheme.colors.tagGreen.icon else JytTheme.colors.fgMuted,
                        modifier = Modifier.size(20.dp),
                    )
                },
                onClick = if (tappable) ({ onStep(step.key) }) else null,
            )
        }
    }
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
private fun EmptyCardBody(title: String, subtitle: String, action: String, onAction: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(JytSpacing.cardPadding),
        verticalArrangement = Arrangement.spacedBy(JytSpacing.sm),
    ) {
        Icon(Icons.Filled.Storefront, contentDescription = null, tint = JytTheme.colors.fgMuted)
        Text(title, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
        Text(subtitle, style = JytText.small, color = JytTheme.colors.fgSubtle)
        JytSecondaryButton(onClick = onAction) { Text(action) }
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
