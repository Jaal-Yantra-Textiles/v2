package com.jyt.partner.ui

import android.net.Uri
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.HowItWillSell
import com.jyt.partner.models.InventoryLevelsResponse
import com.jyt.partner.models.MakerPay
import com.jyt.partner.models.PartnerException
import com.jyt.partner.models.PartnerStoresResponse
import com.jyt.partner.models.ProductDetail
import com.jyt.partner.models.ProductEditRules
import com.jyt.partner.models.ProductUpdateBody
import com.jyt.partner.models.ProductVariantDetail
import com.jyt.partner.models.VariantPriceSave
import com.jyt.partner.models.VariantStockTarget
import com.jyt.partner.models.VariantUpdateBody
import com.jyt.partner.models.formatMoney
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import java.util.Locale

// Open an existing product and edit it (founder: "let partner open existing
// products in the app, they cannot edit anything so far"). Product fields
// here; each variant opens VariantEditScreen.

/** What a variant's stock looks like on its card. */
private fun stockLine(v: ProductVariantDetail): String = when (val t = VariantStockTarget.of(v)) {
    VariantStockTarget.NotTracked -> "Stock not tracked: always available"
    is VariantStockTarget.Item -> "In stock: ${v.inventoryQuantity?.value?.let { HowItWillSell.plain(it) } ?: "?"}" +
        if (v.allowBackorder == true) " · can be ordered at 0" else ""
    VariantStockTarget.Kit -> "Made from a kit of your stock items"
    VariantStockTarget.NoItem -> "Stock tracked, no stock item yet"
}

private fun errorText(e: Exception, fallback: String) = (e as? PartnerException)?.message?.ifBlank { null } ?: e.message ?: fallback

@Composable
fun ProductEditScreen(productId: String, onBack: () -> Unit, onOpenVariant: (String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var store by remember { mutableStateOf<PartnerStoresResponse.StoreSummary?>(null) }
    var product by remember { mutableStateOf<ProductDetail?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }

    // The form: filled once from the server, kept across a variant round trip.
    var filled by rememberSaveable { mutableStateOf(false) }
    var title by rememberSaveable { mutableStateOf("") }
    var subtitle by rememberSaveable { mutableStateOf("") }
    var description by rememberSaveable { mutableStateOf("") }
    var status by rememberSaveable { mutableStateOf("") }
    val keptPhotos = remember { mutableStateListOf<String>() }
    val newPhotos = remember { mutableStateListOf<Uri>() }
    val uploaded = remember { mutableMapOf<Uri, String>() }
    var photosChanged by remember { mutableStateOf(false) }
    var showMediaSource by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var saved by remember { mutableStateOf(false) }

    val capture = rememberMediaCapture(
        onMedia = { newPhotos.add(it); photosChanged = true },
        onError = { error = it },
        onMultiple = { newPhotos.addAll(it); photosChanged = true },
    )

    suspend fun load() {
        try {
            val api = PartnerApi.get(context)
            val s = store ?: api.partnerStores().firstOrNull()
            store = s
            if (s == null) {
                loadError = "You don't have a store yet."
                return
            }
            val p = api.storeProduct(s.id, productId)
            product = p
            if (!filled || keptPhotos.isEmpty() && !photosChanged) {
                keptPhotos.clear(); keptPhotos.addAll(p.photoUrls)
            }
            if (!filled) {
                title = p.title.orEmpty()
                subtitle = p.subtitle.orEmpty()
                description = p.description.orEmpty()
                status = p.status.orEmpty()
                filled = true
            }
            loadError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            loadError = errorText(e, "Couldn't load this product.")
        }
    }
    // Runs again on return from a variant: its card then shows the new price.
    LaunchedEffect(Unit) { load() }

    fun save() {
        val s = store ?: return
        val p = product ?: return
        if (saving) return
        error = null
        saved = false
        ProductEditRules.productProblem(title)?.let { error = it; return }
        scope.launch {
            saving = true
            try {
                val api = PartnerApi.get(context)
                val newUrls = newPhotos.mapNotNull { uri ->
                    uploaded[uri] ?: run {
                        val part = readPart(context, uri) ?: return@run null
                        try {
                            api.uploadPartnerFiles(listOf(part)).firstOrNull()?.url?.also { uploaded[uri] = it }
                        } catch (e: PartnerException.Http) {
                            throw IllegalStateException("A photo could not be uploaded. Try again, or remove that photo.", e)
                        }
                    }
                }
                val images = if (photosChanged) ProductEditRules.images(p.images.orEmpty(), keptPhotos.toList(), newUrls) else null
                val canSetStatus = ProductEditRules.statusChoices(p.status).isNotEmpty()
                api.updateStoreProduct(
                    s.id, productId,
                    ProductUpdateBody(
                        title = title.trim(),
                        description = description.trim(),
                        subtitle = subtitle.trim(),
                        status = if (canSetStatus) status else null,
                        thumbnail = images?.firstOrNull()?.url,
                        images = images,
                    ),
                )
                // Read back what was saved: the screen shows the server's copy.
                val fresh = api.storeProduct(s.id, productId)
                product = fresh
                keptPhotos.clear(); keptPhotos.addAll(fresh.photoUrls)
                newPhotos.clear(); uploaded.clear(); photosChanged = false
                status = fresh.status.orEmpty()
                saved = true
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = errorText(e, "Couldn't save the product. Please try again.")
            } finally {
                saving = false
            }
        }
    }

    Column(Modifier.fillMaxSize().navigationBarsPadding().imePadding()) {
        JytTopBar(
            title = { Text(product?.title ?: "Product") },
            navigationIcon = {
                IconButton(onClick = onBack, enabled = !saving) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") }
            },
        )
        val p = product
        when {
            loadError != null && p == null -> ErrorState("Couldn't open this product", loadError.orEmpty()) { scope.launch { load() } }
            p == null -> ListSkeleton(rows = 4)
            else -> Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState())
                    .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.md),
                verticalArrangement = Arrangement.spacedBy(JytSpacing.md),
            ) {
                Text("Photos", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
                Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                    keptPhotos.toList().forEach { url ->
                        PhotoThumb(model = url, onRemove = { keptPhotos.remove(url); photosChanged = true }, enabled = !saving)
                    }
                    newPhotos.toList().forEach { uri ->
                        PhotoThumb(model = uri, onRemove = { newPhotos.remove(uri); uploaded.remove(uri); photosChanged = true }, enabled = !saving)
                    }
                    JytSecondaryButton(onClick = { showMediaSource = true }, enabled = !saving, modifier = Modifier.height(88.dp)) {
                        Icon(Icons.Filled.PhotoCamera, contentDescription = null)
                        Text("Add photos", modifier = Modifier.padding(start = 6.dp))
                    }
                }
                Text("The first photo is the one buyers see first.", style = JytText.xsmall, color = JytTheme.colors.fgSubtle)

                JytTextField(title, { title = it }, label = { Text("Name") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                JytTextField(subtitle, { subtitle = it }, label = { Text("Subtitle (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                JytTextField(description, { description = it }, label = { Text("Description") }, minLines = 3, modifier = Modifier.fillMaxWidth())

                val choices = ProductEditRules.statusChoices(p.status)
                Text("Status", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
                if (choices.isEmpty()) {
                    Text(
                        "${ProductEditRules.statusLabel(p.status.orEmpty())}. JYT decides this one: it can't be changed here.",
                        style = JytText.small, color = JytTheme.colors.fgSubtle,
                    )
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                        choices.forEach { c ->
                            FilterChip(selected = status == c, onClick = { status = c }, enabled = !saving, label = { Text(ProductEditRules.statusLabel(c)) })
                        }
                    }
                    Text(
                        if (status == "published") "Live: buyers can see and buy it in your store." else "Draft: hidden from buyers.",
                        style = JytText.xsmall, color = JytTheme.colors.fgSubtle,
                    )
                }

                error?.let { Text(it, style = JytText.small, color = JytTheme.colors.fgError) }
                if (saved) Text("Saved.", style = JytText.small, color = JytTheme.colors.fgSubtle)
                JytPrimaryButton(onClick = { save() }, enabled = !saving, modifier = Modifier.fillMaxWidth()) {
                    if (saving) CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = JytTheme.colors.fgOnColor)
                    else Text("Save product")
                }

                Spacer(Modifier.height(JytSpacing.sm))
                DropshipSection(
                    productId, p.metadata,
                    examplePrice = MakerPay.examplePrice(p.variants.orEmpty(), store?.defaultCurrency),
                )
                Spacer(Modifier.height(JytSpacing.sm))
                JytSectionHeading("Variants")
                Text("Tap one to change its price, SKU or stock.", style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
                val currency = store?.defaultCurrency
                p.variants.orEmpty().forEach { v ->
                    val price = currency?.let { c ->
                        VariantPriceSave.editableRows(v.prices.orEmpty(), c)
                            .firstOrNull { it.currencyCode.equals(c, ignoreCase = true) }
                            ?.let { formatMoney(it.amount, it.currencyCode) }
                    } ?: "No price"
                    JytCard(onClick = { onOpenVariant(v.id) }) {
                        JytListRow(
                            title = v.title ?: "Variant",
                            subtitle = listOfNotNull(
                                v.optionLine.ifEmpty { null },
                                v.sku?.ifEmpty { null }?.let { "SKU $it" },
                                price,
                                stockLine(v),
                            ).joinToString(" · "),
                        )
                    }
                }
                Spacer(Modifier.height(JytSpacing.lg))
            }
        }
    }

    if (showMediaSource) MediaSourceSheet(capture = capture, onDismiss = { showMediaSource = false }, multiple = true)
}

@Composable
private fun PhotoThumb(model: Any, onRemove: () -> Unit, enabled: Boolean) {
    Box {
        AsyncImage(
            model = model, contentDescription = "Photo", contentScale = ContentScale.Crop,
            modifier = Modifier.size(88.dp).clip(RoundedCornerShape(8.dp)),
        )
        IconButton(onClick = onRemove, enabled = enabled, modifier = Modifier.align(Alignment.TopEnd).size(28.dp)) {
            Icon(Icons.Filled.Close, contentDescription = "Remove photo")
        }
    }
}

/**
 * One variant: SKU, prices, managed inventory, backorder and the stock at the
 * partner's own warehouse.
 *
 * 🔴 Save re-reads the variant and sends EVERY price back (the save replaces
 * them all); only the plain price boxes the partner changed differ.
 */
@Composable
fun VariantEditScreen(productId: String, variantId: String, onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var store by remember { mutableStateOf<PartnerStoresResponse.StoreSummary?>(null) }
    var variant by remember { mutableStateOf<ProductVariantDetail?>(null) }
    var level by remember { mutableStateOf<InventoryLevelsResponse.Level?>(null) }
    var levelLoaded by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf<String?>(null) }

    var sku by remember { mutableStateOf("") }
    var manage by remember { mutableStateOf(false) }
    var backorder by remember { mutableStateOf(false) }
    var stock by remember { mutableStateOf("") }
    val priceBoxes = remember { mutableStateMapOf<String, String>() }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        try {
            val api = PartnerApi.get(context)
            val s = api.partnerStores().firstOrNull() ?: run { loadError = "You don't have a store yet."; return }
            store = s
            val v = api.storeVariant(s.id, productId, variantId)
            variant = v
            sku = v.sku.orEmpty()
            manage = v.manageInventory == true
            backorder = v.allowBackorder == true
            priceBoxes.clear()
            VariantPriceSave.editableRows(v.prices.orEmpty(), s.defaultCurrency).forEach {
                priceBoxes[it.currencyCode.lowercase(Locale.ROOT)] = HowItWillSell.plain(it.amount)
            }
            // The store currency is offered even when the variant has no price in it.
            s.defaultCurrency?.lowercase(Locale.ROOT)?.let { if (it !in priceBoxes) priceBoxes[it] = "" }
            val target = VariantStockTarget.of(v)
            if (target is VariantStockTarget.Item) {
                level = runCatching { api.inventoryLevels(target.inventoryItemId).firstOrNull() }.getOrNull()
                stock = level?.stockedQuantity?.value?.let { HowItWillSell.plain(it) } ?: "0"
            }
            levelLoaded = true
            loadError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            loadError = errorText(e, "Couldn't load this variant.")
        }
    }
    LaunchedEffect(Unit) { load() }

    fun save() {
        val s = store ?: return
        val v = variant ?: return
        if (saving) return
        error = null
        val edits = when (val r = ProductEditRules.priceEdits(priceBoxes.toMap())) {
            is ProductEditRules.PriceEdits.Bad -> { error = r.message; return }
            is ProductEditRules.PriceEdits.Ok -> r.edits
        }
        val target = VariantStockTarget.of(v)
        val stockValue = if (manage && target is VariantStockTarget.Item) {
            when (val r = ProductEditRules.parseStock(stock)) {
                is ProductEditRules.StockParse.Bad -> { error = r.message; return }
                is ProductEditRules.StockParse.Ok -> r.value
            }
        } else null
        scope.launch {
            saving = true
            try {
                val api = PartnerApi.get(context)
                // Fresh read just before the write: the price set is replaced whole.
                val fresh = api.storeVariant(s.id, productId, variantId)
                // FX markers come only on the product read; a failure there just
                // means no marker is removed (the save itself is unaffected).
                val fromProduct = try {
                    api.storeProduct(s.id, productId).variants.orEmpty().firstOrNull { it.id == variantId }?.prices.orEmpty()
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    emptyList()
                }
                val freshPrices = VariantPriceSave.withFxMarkers(fresh.prices.orEmpty(), fromProduct)
                if (!VariantPriceSave.canSave(freshPrices)) {
                    error = VariantPriceSave.CANT_SAVE
                    return@launch
                }
                val prices = VariantPriceSave.prices(freshPrices, edits)
                api.updateStoreVariant(
                    s.id, productId, variantId,
                    VariantUpdateBody(
                        sku = sku.trim().ifEmpty { null },
                        manageInventory = manage,
                        allowBackorder = backorder,
                        prices = prices,
                    ),
                )
                VariantPriceSave.fxToDetach(freshPrices, edits).forEach { id ->
                    runCatching { api.detachPriceFxMeta(s.id, id) }
                }
                if (stockValue != null && target is VariantStockTarget.Item) {
                    val current = level?.stockedQuantity?.value
                    // No level and 0 typed: nothing to write.
                    val changed = if (current == null) stockValue > 0 else current != stockValue.toDouble()
                    if (changed) {
                        try {
                            api.writeOwnStock(target.inventoryItemId, stockValue)
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            throw IllegalStateException("Prices saved, but the stock could not be saved: ${errorText(e, "try again")}", e)
                        }
                    }
                }
                onBack()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = errorText(e, "Couldn't save the variant. Please try again.")
            } finally {
                saving = false
            }
        }
    }

    Column(Modifier.fillMaxSize().navigationBarsPadding().imePadding()) {
        JytTopBar(
            title = { Text(variant?.title ?: "Variant") },
            navigationIcon = {
                IconButton(onClick = onBack, enabled = !saving) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") }
            },
        )
        val v = variant
        when {
            loadError != null && v == null -> ErrorState("Couldn't open this variant", loadError.orEmpty()) { scope.launch { load() } }
            v == null -> ListSkeleton(rows = 3, thumb = false)
            else -> Column(
                Modifier.weight(1f).verticalScroll(rememberScrollState())
                    .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.md),
                verticalArrangement = Arrangement.spacedBy(JytSpacing.md),
            ) {
                if (v.optionLine.isNotEmpty()) Text(v.optionLine, style = JytText.small, color = JytTheme.colors.fgSubtle)
                JytTextField(sku, { sku = it }, label = { Text("SKU (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())

                Text("Price", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
                val storeCode = store?.defaultCurrency?.lowercase(Locale.ROOT)
                priceBoxes.keys.sortedWith(compareBy({ it != storeCode }, { it })).forEach { code ->
                    JytTextField(
                        priceBoxes[code].orEmpty(),
                        { priceBoxes[code] = it.filter { c -> c.isDigit() || c == '.' || c == ',' } },
                        label = { Text("Price (${code.uppercase(Locale.ROOT)})") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                val otherPrices = v.prices.orEmpty().count { !it.isPlain }
                Text(
                    "What the buyer pays, including GST. A blank box leaves that price as it is." +
                        if (otherPrices > 0) " $otherPrices region or quantity price${if (otherPrices == 1) " is" else "s are"} kept as they are." else "",
                    style = JytText.xsmall, color = JytTheme.colors.fgSubtle,
                )

                SwitchRow("Managed inventory", "Count stock and stop sales at 0.", manage, !saving) { manage = it }
                SwitchRow("Allow backorder", "Can still be ordered when stock is 0 (made to order).", backorder, !saving) { backorder = it }

                Text("Stock", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
                val target = VariantStockTarget.of(v)
                when {
                    !manage -> Text("Not tracked: always available to buy.", style = JytText.small, color = JytTheme.colors.fgSubtle)
                    target is VariantStockTarget.Item -> {
                        JytTextField(
                            stock, { stock = it.filter { c -> c.isDigit() } },
                            label = { Text("In stock at your warehouse") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                        val reserved = level?.reservedQuantity?.value ?: 0.0
                        if (levelLoaded && level == null) {
                            Text("No stock at your warehouse yet. Saving adds it there.", style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
                        } else if (reserved > 0) {
                            Text("${HowItWillSell.plain(reserved)} held for orders not yet shipped.", style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
                        }
                    }
                    target == VariantStockTarget.Kit -> Text(
                        "Made from a kit of your stock items. Change their stock under Inventory on the web portal.",
                        style = JytText.small, color = JytTheme.colors.fgSubtle,
                    )
                    else -> Text(
                        "Stock is tracked but this variant has no stock item yet. Save, then set its stock on the web portal.",
                        style = JytText.small, color = JytTheme.colors.fgSubtle,
                    )
                }

                error?.let { Text(it, style = JytText.small, color = JytTheme.colors.fgError) }
                JytPrimaryButton(onClick = { save() }, enabled = !saving, modifier = Modifier.fillMaxWidth()) {
                    if (saving) CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = JytTheme.colors.fgOnColor)
                    else Text("Save variant")
                }
            }
        }
    }
}

@Composable
internal fun SwitchRow(title: String, hint: String?, checked: Boolean, enabled: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.weight(1f)) {
            Text(title, style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
            hint?.let { Text(it, style = JytText.xsmall, color = JytTheme.colors.fgSubtle) }
        }
        Switch(checked = checked, onCheckedChange = onChange, enabled = enabled)
    }
}
