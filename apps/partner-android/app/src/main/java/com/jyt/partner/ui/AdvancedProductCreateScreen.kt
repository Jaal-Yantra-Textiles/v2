package com.jyt.partner.ui

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.AdvancedProductDraft
import com.jyt.partner.models.AdvancedProductForm
import com.jyt.partner.models.HowItWillSell
import com.jyt.partner.models.ItemStock
import com.jyt.partner.models.KitRowDraft
import com.jyt.partner.models.OptionDraft
import com.jyt.partner.models.OptionPalettesResponse
import com.jyt.partner.models.OrganizeChoice
import com.jyt.partner.models.PartnerException
import com.jyt.partner.models.PartnerInventoryItemsResponse
import com.jyt.partner.models.PartnerStoresResponse
import com.jyt.partner.models.SellStep
import com.jyt.partner.models.SharedOption
import com.jyt.partner.models.ShippingProfilesPreviewResponse
import com.jyt.partner.models.StoreProduct
import com.jyt.partner.models.VariantDraft
import com.jyt.partner.models.VariantStockTarget
import com.jyt.partner.models.formatMoney
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import java.util.Locale

// Advanced "Add a product" (#2992 steps on the phone): Details → Organize →
// Options → Variants → (Inventory kits) → How it will sell. The quick form
// (AddProductScreen) stays beside it.

/** A step of the wizard; the last one is "How it will sell". */
private sealed class CreateStep(val title: String) {
    data class Form(val step: SellStep) : CreateStep(step.title)
    data object Review : CreateStep(HowItWillSell.HEADER)
}

/** What the steps read; each piece is null when its call failed (hidden). */
private class CreateLookups(
    val palettes: List<OptionPalettesResponse.Palette>? = null,
    val shipping: ShippingProfilesPreviewResponse.Preview? = null,
    val types: List<OrganizeChoice>? = null,
    val collections: List<OrganizeChoice>? = null,
    val categories: List<OrganizeChoice>? = null,
    val tags: List<OrganizeChoice>? = null,
    val items: PartnerInventoryItemsResponse? = null,
)

private suspend fun <T> soft(block: suspend () -> T): T? = try {
    block()
} catch (e: CancellationException) {
    throw e
} catch (e: Exception) {
    null
}

@Composable
fun AdvancedProductCreateScreen(onBack: () -> Unit, onCreated: (StoreProduct) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var store by remember { mutableStateOf<PartnerStoresResponse.StoreSummary?>(null) }
    var storeError by remember { mutableStateOf<String?>(null) }
    var lookups by remember { mutableStateOf(CreateLookups()) }

    var draft by remember { mutableStateOf(AdvancedProductDraft()) }
    val ownValueText = remember { mutableStateMapOf<String, String>() }
    val photos = remember { mutableStateListOf<Uri>() }
    val uploaded = remember { mutableMapOf<Uri, String>() }
    var showMediaSource by remember { mutableStateOf(false) }
    var stepIndex by remember { mutableStateOf(0) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var savedProduct by remember { mutableStateOf<StoreProduct?>(null) }
    var savedNote by remember { mutableStateOf<String?>(null) }

    val capture = rememberMediaCapture(onMedia = { photos.add(it) }, onError = { error = it }, onMultiple = { photos.addAll(it) })

    LaunchedEffect(Unit) {
        val api = PartnerApi.get(context)
        try {
            store = api.partnerStores().firstOrNull()
            if (store == null) storeError = "You don't have a store yet. Set one up first."
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            storeError = e.message ?: "Couldn't load your store."
            return@LaunchedEffect
        }
        // Every lookup is optional: a failure hides that piece, nothing blocks.
        lookups = coroutineScope {
            val palettes = async { soft { api.optionPalettes() } }
            val shipping = async { soft { api.newProductShippingProfile() } }
            val types = async { soft { api.productTypes() } }
            val collections = async { soft { api.productCollections() } }
            val categories = async { soft { api.productCategories() } }
            val tags = async { soft { api.productTags() } }
            val items = async { soft { api.partnerInventoryItems() } }
            CreateLookups(
                palettes.await(), shipping.await(), types.await(), collections.await(),
                categories.await(), tags.await(), items.await(),
            )
        }
    }

    val currency = store?.defaultCurrency?.lowercase(Locale.ROOT) ?: "inr"
    val shared = lookups.palettes.orEmpty().map { SharedOption.of(it) }
    val steps = buildList {
        add(CreateStep.Form(SellStep.DETAILS))
        add(CreateStep.Form(SellStep.ORGANIZE))
        add(CreateStep.Form(SellStep.OPTIONS))
        add(CreateStep.Form(SellStep.VARIANTS))
        if (AdvancedProductForm.needsKitStep(draft)) add(CreateStep.Form(SellStep.INVENTORY))
        add(CreateStep.Review)
    }
    if (stepIndex > steps.lastIndex) stepIndex = steps.lastIndex
    val step = steps[stepIndex]

    fun update(next: AdvancedProductDraft) {
        draft = next.copy(variants = AdvancedProductForm.regenerate(next.options, next.title.trim(), next.variants))
    }
    fun goTo(s: SellStep) {
        val i = steps.indexOfFirst { it is CreateStep.Form && it.step == s }
        if (i >= 0) stepIndex = i
    }

    fun submit(publish: Boolean) {
        val s = store ?: return
        if (sending) return
        error = null
        val needed = AdvancedProductForm.stillNeeded(draft)
        if (needed.isNotEmpty()) { error = needed.joinToString("\n"); return }
        scope.launch {
            sending = true
            try {
                val api = PartnerApi.get(context)
                val urls = photos.mapNotNull { uri ->
                    uploaded[uri] ?: run {
                        val part = readPart(context, uri) ?: return@run null
                        try {
                            api.uploadPartnerFiles(listOf(part)).firstOrNull()?.url?.also { uploaded[uri] = it }
                        } catch (e: PartnerException.Http) {
                            throw IllegalStateException("A photo could not be uploaded. Try again, or remove that photo.", e)
                        }
                    }
                }
                val created = api.createAdvancedProduct(s.id, AdvancedProductForm.body(draft, currency, urls, publish, shared))
                // Starting stock: written at the partner's own warehouse once the
                // product exists (best effort: the product is saved either way).
                val wanted = AdvancedProductForm.startingStock(draft)
                val missed = mutableListOf<String>()
                if (wanted.isNotEmpty()) {
                    val detail = soft { api.storeProduct(s.id, created.id) }
                    for ((title, qty) in wanted) {
                        val v = detail?.variants?.firstOrNull { it.title == title }
                        val target = v?.let { VariantStockTarget.of(it) }
                        val ok = target is VariantStockTarget.Item && soft { api.writeOwnStock(target.inventoryItemId, qty) } != null
                        if (!ok) missed += title
                    }
                }
                if (missed.isEmpty()) {
                    onCreated(created)
                } else {
                    savedProduct = created
                    savedNote = "Saved. The starting stock could not be set for ${missed.joinToString(", ")}. Open the product and set it there."
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = (e as? PartnerException)?.message?.ifBlank { null } ?: e.message ?: "Couldn't save the product. Please try again."
            } finally {
                sending = false
            }
        }
    }

    Column(Modifier.fillMaxSize().navigationBarsPadding().imePadding()) {
        JytTopBar(
            title = { Text("Add a product") },
            navigationIcon = {
                IconButton(onClick = { if (stepIndex > 0) stepIndex-- else onBack() }, enabled = !sending) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                }
            },
        )
        if (storeError != null) {
            Box(Modifier.fillMaxSize()) { EmptyState(Icons.Filled.Storefront, "Can't add a product yet", storeError.orEmpty()) }
            return@Column
        }
        Text(
            "Step ${stepIndex + 1} of ${steps.size} · ${step.title}",
            style = JytText.xsmall, color = JytTheme.colors.fgSubtle,
            modifier = Modifier.padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.sm),
        )
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState())
                .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(JytSpacing.md),
        ) {
            when (step) {
                is CreateStep.Form -> when (step.step) {
                    SellStep.DETAILS -> DetailsStep(draft, photos, sending, onChange = ::update, onAddPhoto = { showMediaSource = true }) { uri ->
                        photos.remove(uri); uploaded.remove(uri)
                    }
                    SellStep.ORGANIZE -> OrganizeStep(draft, lookups, ::update)
                    SellStep.OPTIONS -> OptionsStep(draft, lookups.palettes, ownValueText, ::update)
                    SellStep.VARIANTS -> VariantsStep(draft, currency, ::update)
                    SellStep.INVENTORY -> KitsStep(draft, lookups.items, ::update)
                }
                CreateStep.Review -> ReviewStep(draft, currency, photos.firstOrNull(), lookups, ::goTo)
            }
            Spacer(Modifier.height(JytSpacing.sm))
        }

        Column(Modifier.padding(JytSpacing.gutter), verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
            savedNote?.let { note ->
                Text(note, style = JytText.small, color = JytTheme.colors.fgError)
                JytPrimaryButton(onClick = { savedProduct?.let(onCreated) }, modifier = Modifier.fillMaxWidth()) { Text("Go to products") }
                return@Column
            }
            error?.let { Text(it, style = JytText.small, color = JytTheme.colors.fgError) }
            if (step is CreateStep.Review) {
                val needed = AdvancedProductForm.stillNeeded(draft)
                if (needed.isNotEmpty()) {
                    Text("Still needed:", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
                    needed.forEach { Text("• $it", style = JytText.small, color = JytTheme.colors.fgSubtle) }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                    JytSecondaryButton(onClick = { submit(false) }, enabled = !sending && needed.isEmpty() && store != null, modifier = Modifier.weight(1f)) {
                        Text("Save as draft")
                    }
                    JytPrimaryButton(onClick = { submit(true) }, enabled = !sending && needed.isEmpty() && store != null, modifier = Modifier.weight(1f)) {
                        if (sending) CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = JytTheme.colors.fgOnColor)
                        else Text("Publish")
                    }
                }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                    if (stepIndex > 0) {
                        JytSecondaryButton(onClick = { stepIndex-- }, modifier = Modifier.weight(1f)) { Text("Back") }
                    }
                    JytPrimaryButton(onClick = { stepIndex++ }, modifier = Modifier.weight(1f)) { Text("Next: ${steps[stepIndex + 1].title}") }
                }
            }
        }
    }

    if (showMediaSource) MediaSourceSheet(capture = capture, onDismiss = { showMediaSource = false }, multiple = true)
}

// ── Steps ───────────────────────────────────────────────────────────────

@Composable
private fun DetailsStep(
    draft: AdvancedProductDraft,
    photos: List<Uri>,
    sending: Boolean,
    onChange: (AdvancedProductDraft) -> Unit,
    onAddPhoto: () -> Unit,
    onRemovePhoto: (Uri) -> Unit,
) {
    Text("Photos", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
        photos.forEach { uri ->
            Box {
                AsyncImage(
                    model = uri, contentDescription = "Photo", contentScale = ContentScale.Crop,
                    modifier = Modifier.size(88.dp).clip(RoundedCornerShape(8.dp)),
                )
                IconButton(onClick = { onRemovePhoto(uri) }, enabled = !sending, modifier = Modifier.align(Alignment.TopEnd).size(28.dp)) {
                    Icon(Icons.Filled.Close, contentDescription = "Remove photo")
                }
            }
        }
        JytSecondaryButton(onClick = onAddPhoto, enabled = !sending, modifier = Modifier.height(88.dp)) {
            Icon(Icons.Filled.PhotoCamera, contentDescription = null)
            Text(if (photos.isEmpty()) "Add photos" else "Add more", modifier = Modifier.padding(start = 6.dp))
        }
    }
    Text("The first photo is the one buyers see first.", style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
    JytTextField(draft.title, { onChange(draft.copy(title = it)) }, label = { Text("Name") },
        placeholder = { Text("e.g. Kani Pashmina Shawl") }, singleLine = true, modifier = Modifier.fillMaxWidth())
    JytTextField(draft.subtitle, { onChange(draft.copy(subtitle = it)) }, label = { Text("Subtitle (optional)") },
        singleLine = true, modifier = Modifier.fillMaxWidth())
    JytTextField(draft.description, { onChange(draft.copy(description = it)) }, label = { Text("Description (optional)") },
        placeholder = { Text("Fabric, size, how it is made") }, minLines = 3, modifier = Modifier.fillMaxWidth())
}

@Composable
private fun OrganizeStep(draft: AdvancedProductDraft, lookups: CreateLookups, onChange: (AdvancedProductDraft) -> Unit) {
    lookups.types?.takeIf { it.isNotEmpty() }?.let { types ->
        SinglePick("Type (optional)", types, draft.typeId) { onChange(draft.copy(typeId = it)) }
    }
    lookups.collections?.takeIf { it.isNotEmpty() }?.let { cols ->
        SinglePick("Collection (optional)", cols, draft.collectionId) { onChange(draft.copy(collectionId = it)) }
    }
    lookups.categories?.takeIf { it.isNotEmpty() }?.let { cats ->
        MultiPick("Categories (optional)", cats, draft.categoryIds) { onChange(draft.copy(categoryIds = it)) }
    }
    lookups.tags?.takeIf { it.isNotEmpty() }?.let { tags ->
        MultiPick("Tags (optional)", tags, draft.tagIds) { onChange(draft.copy(tagIds = it)) }
    }
    if (listOf(lookups.types, lookups.collections, lookups.categories, lookups.tags).all { it.isNullOrEmpty() }) {
        Text("No types, collections, categories or tags in your store yet. You can add them on the web portal.",
            style = JytText.small, color = JytTheme.colors.fgSubtle)
    }
    // Shown, not picked: the server puts every new product on this profile.
    AdvancedProductForm.shippingProfileText(lookups.shipping)?.let { (title, detail) ->
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
            Text("Shipping profile", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
            JytBadge("Set for you")
        }
        JytCard {
            Column(Modifier.padding(JytSpacing.md), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
                Text(detail, style = JytText.small, color = JytTheme.colors.fgSubtle)
            }
        }
    }
}

@Composable
private fun SinglePick(label: String, options: List<OrganizeChoice>, selected: String?, onPick: (String?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
        Box {
            JytSecondaryButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
                Text("${options.firstOrNull { it.id == selected }?.label ?: "None"} ▾", modifier = Modifier.weight(1f))
            }
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                DropdownMenuItem(text = { Text("None") }, onClick = { open = false; onPick(null) })
                options.forEach { o -> DropdownMenuItem(text = { Text(o.label) }, onClick = { open = false; onPick(o.id) }) }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MultiPick(label: String, options: List<OrganizeChoice>, selected: List<String>, onChange: (List<String>) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(label, style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
            options.forEach { o ->
                val on = o.id in selected
                FilterChip(selected = on, onClick = { onChange(if (on) selected - o.id else selected + o.id) }, label = { Text(o.label) })
            }
        }
    }
}

private fun hexColor(hex: String?): Color? = runCatching {
    val h = hex?.trim()?.removePrefix("#") ?: return null
    if (h.length != 6) return null
    Color(0xFF000000 or h.toLong(16))
}.getOrNull()

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun OptionsStep(
    draft: AdvancedProductDraft,
    palettes: List<OptionPalettesResponse.Palette>?,
    ownValueText: MutableMap<String, String>,
    onChange: (AdvancedProductDraft) -> Unit,
) {
    fun setOption(id: String, f: (OptionDraft) -> OptionDraft) =
        onChange(draft.copy(options = draft.options.map { if (it.id == id) f(it) else it }))
    fun remove(id: String) { ownValueText.remove(id); onChange(draft.copy(options = draft.options.filter { it.id != id })) }

    Text("Sizes, colours and other choices a buyer picks. Leave empty for a product with one version.",
        style = JytText.small, color = JytTheme.colors.fgSubtle)

    val usedShared = draft.options.mapNotNull { it.sharedId }.toSet()
    val available = palettes.orEmpty().filter { it.id !in usedShared }
    if (available.isNotEmpty()) {
        JytSectionHeading("Shared options")
        available.forEach { p ->
            JytCard {
                JytListRow(
                    title = p.title,
                    subtitle = "${p.values.orEmpty().size} values to pick from",
                    trailing = {
                        JytSecondaryButton(onClick = {
                            onChange(draft.copy(options = draft.options + OptionDraft(p.title, emptyList(), sharedId = p.id)))
                        }) { Text("Use") }
                    },
                )
            }
        }
    }

    JytSectionHeading("Your options")
    draft.options.forEach { o ->
        val palette = palettes?.firstOrNull { it.id == o.sharedId }
        JytCard {
            Column(Modifier.padding(JytSpacing.md), verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (palette != null) {
                        Text(o.title, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase, modifier = Modifier.weight(1f))
                        JytBadge("Shared")
                    } else {
                        JytTextField(o.title, { t -> setOption(o.id) { it.copy(title = t) } }, label = { Text("Option name") },
                            placeholder = { Text("e.g. Border") }, singleLine = true, modifier = Modifier.weight(1f))
                    }
                    IconButton(onClick = { remove(o.id) }) { Icon(Icons.Filled.Close, contentDescription = "Remove option") }
                }
                if (palette != null) {
                    Text("Pick the values you sell", style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                        palette.values.orEmpty().forEach { v ->
                            val on = o.values.any { it == v.value }
                            FilterChip(
                                selected = on,
                                onClick = { setOption(o.id) { it.copy(values = if (on) it.values - v.value else it.values + v.value) } },
                                label = { Text(v.value) },
                                leadingIcon = hexColor(v.hex)?.let { c ->
                                    {
                                        Box(
                                            Modifier.size(14.dp).clip(CircleShape).background(c)
                                                .border(1.dp, JytTheme.colors.borderBase, CircleShape)
                                        )
                                    }
                                },
                            )
                        }
                    }
                } else {
                    val raw = ownValueText[o.id] ?: o.values.joinToString(", ")
                    JytTextField(raw, { t ->
                        ownValueText[o.id] = t
                        setOption(o.id) { it.copy(values = AdvancedProductForm.ownValues(t)) }
                    }, label = { Text("Values") }, placeholder = { Text("Plain, Indigo border") }, singleLine = true,
                        modifier = Modifier.fillMaxWidth())
                }
            }
        }
    }
    JytSecondaryButton(onClick = { onChange(draft.copy(options = draft.options + OptionDraft("", emptyList()))) }) {
        Text("Add option")
    }
    val n = AdvancedProductForm.combinationCount(draft.options)
    Text(
        if (AdvancedProductForm.usableOptions(draft.options).isEmpty()) "One version of the product."
        else "$n ${if (n == 1) "variant" else "variants"}. Prices and stock are set next.",
        style = JytText.xsmall, color = JytTheme.colors.fgSubtle,
    )
}

@Composable
private fun VariantsStep(draft: AdvancedProductDraft, currency: String, onChange: (AdvancedProductDraft) -> Unit) {
    fun set(key: List<String>, f: (VariantDraft) -> VariantDraft) =
        onChange(draft.copy(variants = draft.variants.map { if (it.key == key) f(it) else it }))
    val code = currency.uppercase(Locale.ROOT)
    draft.variants.forEach { v ->
        JytCard {
            Column(Modifier.padding(JytSpacing.md), verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (draft.variants.size > 1) {
                        Checkbox(checked = v.shouldCreate, onCheckedChange = { c -> set(v.key) { it.copy(shouldCreate = c) } })
                    }
                    Text(v.title.ifEmpty { "Your product" }, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
                }
                if (v.shouldCreate) {
                    JytTextField(v.price, { t -> set(v.key) { it.copy(price = t.filter { c -> c.isDigit() || c == '.' || c == ',' }) } },
                        label = { Text("Price ($code)") }, supportingText = { Text("What the buyer pays, including GST.") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), singleLine = true,
                        modifier = Modifier.fillMaxWidth())
                    JytTextField(v.sku, { t -> set(v.key) { it.copy(sku = t) } }, label = { Text("SKU (optional)") },
                        singleLine = true, modifier = Modifier.fillMaxWidth())
                    SwitchRow("Managed inventory", "Count stock and stop sales at 0.", v.manageInventory, true) { c ->
                        set(v.key) { it.copy(manageInventory = c, inventoryKit = if (c) it.inventoryKit else false) }
                    }
                    SwitchRow("Allow backorder", "Can be ordered when stock is 0 (made to order).", v.allowBackorder, true) { c ->
                        set(v.key) { it.copy(allowBackorder = c) }
                    }
                    if (v.manageInventory) {
                        SwitchRow("Has inventory kit", "Made from your stock items, like 12 m of fabric.", v.inventoryKit, true) { c ->
                            set(v.key) { it.copy(inventoryKit = c, kit = if (c && it.kit.isEmpty()) listOf(KitRowDraft()) else it.kit) }
                        }
                    }
                    if (v.manageInventory && !v.inventoryKit) {
                        JytTextField(v.stock, { t -> set(v.key) { it.copy(stock = t.filter { c -> c.isDigit() }) } },
                            label = { Text("Stock (how many you have)") },
                            supportingText = { Text("Set at your warehouse right after saving. Empty means 0.") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true,
                            modifier = Modifier.fillMaxWidth())
                    }
                }
            }
        }
    }
}

@Composable
private fun KitsStep(draft: AdvancedProductDraft, items: PartnerInventoryItemsResponse?, onChange: (AdvancedProductDraft) -> Unit) {
    fun set(key: List<String>, f: (VariantDraft) -> VariantDraft) =
        onChange(draft.copy(variants = draft.variants.map { if (it.key == key) f(it) else it }))
    val list = items?.inventoryItems.orEmpty()
    Text("What one sale uses from your stock. Each sale takes that many of each item.",
        style = JytText.small, color = JytTheme.colors.fgSubtle)
    if (items == null) {
        Text("Couldn't load your stock items. Go back and untick Has inventory kit, or try again later.",
            style = JytText.small, color = JytTheme.colors.fgError)
    } else if (list.isEmpty()) {
        Text("No stock items in your warehouse yet.", style = JytText.small, color = JytTheme.colors.fgSubtle)
    }
    draft.variants.filter { it.shouldCreate && it.manageInventory && it.inventoryKit }.forEach { v ->
        JytCard {
            Column(Modifier.padding(JytSpacing.md), verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                Text(v.title, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
                v.kit.forEach { row ->
                    fun setRow(f: (KitRowDraft) -> KitRowDraft) = set(v.key) { it.copy(kit = it.kit.map { r -> if (r.id == row.id) f(r) else r }) }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                        Box(Modifier.weight(1f)) {
                            SinglePick("Item", list.map { OrganizeChoice(it.id, it.label) }, row.itemId) { id -> setRow { it.copy(itemId = id) } }
                        }
                        JytTextField(row.quantity, { t -> setRow { it.copy(quantity = t.filter { c -> c.isDigit() || c == '.' }) } },
                            label = { Text("Qty") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true, modifier = Modifier.weight(0.5f))
                        IconButton(onClick = { set(v.key) { it.copy(kit = it.kit.filter { r -> r.id != row.id }) } }) {
                            Icon(Icons.Filled.Close, contentDescription = "Remove item")
                        }
                    }
                }
                JytTextButton(onClick = { set(v.key) { it.copy(kit = it.kit + KitRowDraft()) } }) { Text("Add item") }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ReviewStep(
    draft: AdvancedProductDraft,
    currency: String,
    photo: Uri?,
    lookups: CreateLookups,
    onGoTo: (SellStep) -> Unit,
) {
    val items: Map<String, ItemStock> = lookups.items?.itemStock.orEmpty()
    val inputs = AdvancedProductForm.sellInputs(draft, currency)
    val chosen = inputs.filter { it.shouldCreate }
    val sales = chosen.map { HowItWillSell.describeVariantSale(it, currency, items) }
    val warnings = HowItWillSell.productSaleWarnings(inputs, currency, items, photo != null)
    fun money(p: Double?) = p?.let { formatMoney(it, currency) } ?: HowItWillSell.NO_PRICE_SHORT

    Text(HowItWillSell.INTRO, style = JytText.small, color = JytTheme.colors.fgSubtle)

    JytSectionHeading(HowItWillSell.WARNINGS_HEADER)
    if (warnings.isEmpty()) {
        Text(HowItWillSell.ALL_GOOD, style = JytText.small, color = JytTheme.colors.fgSubtle)
    } else {
        warnings.forEach { w ->
            JytCard {
                Column(Modifier.padding(JytSpacing.md), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(HowItWillSell.warningText(w), style = JytText.small, color = JytTheme.colors.fgBase)
                    w.step?.let { s -> JytTextButton(onClick = { onGoTo(s) }) { Text(HowItWillSell.fixIt(s)) } }
                }
            }
        }
    }

    // Shop preview: first photo, title, price, option pickers, buy button.
    JytSectionHeading(HowItWillSell.PREVIEW_HEADER)
    val optionTitles = AdvancedProductForm.usableOptions(draft.options).map { it.title }
    val picked = remember { mutableStateMapOf<String, String>() }
    val selected = sales.firstOrNull { s -> optionTitles.all { t -> picked[t] == null || s.options[t] == picked[t] } } ?: sales.firstOrNull()
    JytCard {
        Column(Modifier.padding(JytSpacing.md), verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
            if (photo != null) {
                AsyncImage(model = photo, contentDescription = "Main photo", contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().height(180.dp).clip(RoundedCornerShape(8.dp)))
            } else {
                Box(Modifier.fillMaxWidth().height(120.dp).background(JytTheme.colors.bgSubtle, RoundedCornerShape(8.dp)),
                    contentAlignment = Alignment.Center) {
                    Text(HowItWillSell.NO_PHOTO, style = JytText.small, color = JytTheme.colors.fgSubtle)
                }
            }
            Text(draft.title.ifBlank { "Your product" }, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
            Text(money(selected?.price), style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
            AdvancedProductForm.usableOptions(draft.options).forEach { o ->
                Text(o.title, style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                    o.values.forEach { value ->
                        FilterChip(
                            selected = (selected?.options?.get(o.title) ?: picked[o.title]) == value,
                            onClick = { picked[o.title] = value },
                            label = { Text(value) },
                        )
                    }
                }
            }
            selected?.let { s ->
                val (label, buyable) = HowItWillSell.badge(s)
                JytPrimaryButton(onClick = {}, enabled = buyable, modifier = Modifier.fillMaxWidth()) { Text(label) }
                Text(HowItWillSell.stockText(s.stock), style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
            }
            Text(HowItWillSell.PREVIEW_NOTE, style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
        }
    }

    JytSectionHeading(HowItWillSell.VARIANTS_HEADER)
    sales.forEach { s ->
        val (label, buyable) = HowItWillSell.badge(s)
        JytCard {
            Column(Modifier.padding(JytSpacing.md), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(s.title.ifBlank { "Your product" }, style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase, modifier = Modifier.weight(1f))
                    Text(money(s.price), style = JytText.small, color = JytTheme.colors.fgBase)
                    Spacer(Modifier.size(JytSpacing.sm))
                    JytBadge(label, if (buyable) JytBadgeColor.GREEN else JytBadgeColor.RED)
                }
                Text(HowItWillSell.stockText(s.stock), style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
            }
        }
    }

    JytSectionHeading(HowItWillSell.WHERE_HEADER)
    Text(HowItWillSell.NO_CHANNELS, style = JytText.small, color = JytTheme.colors.fgBase)
    Text(AdvancedProductForm.shippingLine(lookups.shipping), style = JytText.small, color = JytTheme.colors.fgBase)
    Text(HowItWillSell.DRAFT_OR_PUBLISH, style = JytText.small, color = JytTheme.colors.fgSubtle)
}
