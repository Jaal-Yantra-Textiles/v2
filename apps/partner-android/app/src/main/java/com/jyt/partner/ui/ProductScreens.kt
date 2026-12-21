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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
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
import com.jyt.partner.models.AddProductForm
import com.jyt.partner.models.PartnerException
import com.jyt.partner.models.PartnerStoresResponse
import com.jyt.partner.models.ProductDraft
import com.jyt.partner.models.ProductRequest
import com.jyt.partner.models.StoreProduct
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

// #2717 — the seller's catalogue and "Add a product".

@Composable
fun ProductsScreen(
    onBack: () -> Unit,
    onAddProduct: () -> Unit,
    onCreateStore: () -> Unit,
    onAddAdvanced: () -> Unit = onAddProduct,
    onOpenProduct: (String) -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var store by remember { mutableStateOf<PartnerStoresResponse.StoreSummary?>(null) }
    var products by remember { mutableStateOf<List<StoreProduct>?>(null) }
    var noStore by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var addMenu by remember { mutableStateOf(false) }

    suspend fun load() {
        try {
            val api = PartnerApi.get(context)
            val s = api.partnerStores().firstOrNull()
            store = s
            noStore = s == null
            products = s?.let { api.storeProducts(it.id).newestFirst } ?: emptyList()
            error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = e.message ?: "Couldn't load your products."
        }
    }
    LaunchedEffect(Unit) { load() }

    Column(Modifier.fillMaxSize().navigationBarsPadding()) {
        JytTopBar(
            title = { Text("Products") },
            navigationIcon = {
                IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back") }
            },
            actions = {
                if (store != null) {
                    Box {
                        IconButton(onClick = { addMenu = true }) { Icon(Icons.Filled.Add, contentDescription = "Add a product") }
                        // Quick add stays; "all steps" is the web's full create form.
                        DropdownMenu(expanded = addMenu, onDismissRequest = { addMenu = false }) {
                            DropdownMenuItem(
                                text = { Text("Quick add") },
                                onClick = { addMenu = false; onAddProduct() },
                            )
                            DropdownMenuItem(
                                text = { Text("Add with all steps") },
                                onClick = { addMenu = false; onAddAdvanced() },
                            )
                        }
                    }
                }
            },
        )
        val list = products
        when {
            error != null && list == null -> ErrorState("Couldn't load your products", error.orEmpty()) { scope.launch { load() } }
            list == null -> ListSkeleton(rows = 5)
            noStore -> Box(Modifier.fillMaxSize()) {
                EmptyState(Icons.Filled.Storefront, "No store yet", "Set up your store first, then add products to it.")
                JytPrimaryButton(onClick = onCreateStore, modifier = Modifier.align(Alignment.BottomCenter).padding(JytSpacing.xl)) {
                    Text("Set up your store")
                }
            }
            list.isEmpty() -> Box(Modifier.fillMaxSize()) {
                EmptyState(Icons.Filled.Storefront, "No products yet", "Add a name, a price and a photo. It goes live in your store.")
                JytPrimaryButton(onClick = onAddProduct, modifier = Modifier.align(Alignment.BottomCenter).padding(JytSpacing.xl)) {
                    Text("Add a product")
                }
            }
            else -> LazyColumn(Modifier.fillMaxSize()) {
                items(list, key = { it.id }) { p ->
                    ProductRow(p, store?.defaultCurrency, onClick = { onOpenProduct(p.id) })
                    JytDivider()
                }
                item {
                    Text(
                        "Tap a product to edit its name, photos, prices and stock.",
                        style = JytText.xsmall,
                        color = JytTheme.colors.fgSubtle,
                        modifier = Modifier.padding(JytSpacing.gutter),
                    )
                }
            }
        }
    }
}

@Composable
fun AddProductScreen(onBack: () -> Unit, onCreated: (StoreProduct) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var store by remember { mutableStateOf<PartnerStoresResponse.StoreSummary?>(null) }
    var storeError by remember { mutableStateOf<String?>(null) }

    var title by rememberSaveable { mutableStateOf("") }
    var price by rememberSaveable { mutableStateOf("") }
    var description by rememberSaveable { mutableStateOf("") }
    var stock by rememberSaveable { mutableStateOf("") }
    var sizes by rememberSaveable { mutableStateOf("") }
    var colours by rememberSaveable { mutableStateOf("") }
    var showVariants by rememberSaveable { mutableStateOf(false) }
    val photos = remember { mutableStateListOf<Uri>() }
    // Uploaded already: a retry after a failed save uploads only what's missing.
    val uploaded = remember { mutableMapOf<Uri, String>() }
    var showMediaSource by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    val capture = rememberMediaCapture(
        onMedia = { photos.add(it) },
        onError = { error = it },
        onMultiple = { photos.addAll(it) },
    )

    LaunchedEffect(Unit) {
        try {
            store = PartnerApi.get(context).partnerStores().firstOrNull()
            if (store == null) storeError = "You don't have a store yet. Set one up first."
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            storeError = e.message ?: "Couldn't load your store."
        }
    }

    val hasVariants = AddProductForm.splitValues(sizes).isNotEmpty() || AddProductForm.splitValues(colours).isNotEmpty()
    val currency = store?.defaultCurrency?.uppercase() ?: "INR"

    fun draft() = ProductDraft(title, price, description, if (hasVariants) "" else stock, sizes, colours)

    suspend fun uploadPhotos(): List<String> {
        val api = PartnerApi.get(context)
        return photos.mapNotNull { uri ->
            uploaded[uri] ?: run {
                val part = readPart(context, uri) ?: return@run null
                try {
                    api.uploadPartnerFiles(listOf(part)).firstOrNull()?.url?.also { uploaded[uri] = it }
                } catch (e: PartnerException.Http) {
                    throw IllegalStateException("A photo could not be uploaded. Try again, or remove that photo.", e)
                }
            }
        }
    }

    fun submit() {
        val s = store ?: return
        if (sending) return
        error = null
        scope.launch {
            sending = true
            try {
                // Check the form BEFORE uploading any photo.
                val check = AddProductForm.build(draft(), s.defaultCurrency, emptyList())
                if (check is ProductRequest.Invalid) {
                    error = check.message
                    return@launch
                }
                val api = PartnerApi.get(context)
                val created = when (val request = AddProductForm.build(draft(), s.defaultCurrency, uploadPhotos())) {
                    is ProductRequest.Invalid -> { error = request.message; return@launch }
                    is ProductRequest.Quick -> api.createQuickProduct(s.id, request.body)
                    is ProductRequest.WithOptions -> api.createProductWithOptions(s.id, request.body)
                }
                onCreated(created)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = e.message ?: "Couldn't add the product. Please try again."
            } finally {
                sending = false
            }
        }
    }

    Column(Modifier.fillMaxSize().navigationBarsPadding().imePadding()) {
        JytTopBar(
            title = { Text("Add a product") },
            navigationIcon = {
                IconButton(onClick = onBack, enabled = !sending) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                }
            },
        )
        if (storeError != null) {
            Box(Modifier.fillMaxSize()) {
                EmptyState(Icons.Filled.Storefront, "Can't add a product yet", storeError.orEmpty())
            }
            return@Column
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.md),
            verticalArrangement = Arrangement.spacedBy(JytSpacing.md),
        ) {
            // Photos first: a product sells on its picture.
            Text("Photos", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
            Row(
                Modifier.horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm),
            ) {
                photos.forEachIndexed { index, uri ->
                    Box {
                        AsyncImage(
                            model = uri,
                            contentDescription = if (index == 0) "Main photo" else "Photo ${index + 1}",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.size(88.dp).clip(RoundedCornerShape(8.dp)),
                        )
                        IconButton(
                            onClick = { photos.remove(uri); uploaded.remove(uri) },
                            enabled = !sending,
                            modifier = Modifier.align(Alignment.TopEnd).size(28.dp),
                        ) { Icon(Icons.Filled.Close, contentDescription = "Remove photo") }
                    }
                }
                JytSecondaryButton(
                    onClick = { showMediaSource = true },
                    enabled = !sending,
                    modifier = Modifier.height(88.dp),
                ) {
                    Icon(Icons.Filled.PhotoCamera, contentDescription = null)
                    Text(if (photos.isEmpty()) "Add photos" else "Add more", modifier = Modifier.padding(start = 6.dp))
                }
            }
            if (photos.isNotEmpty()) {
                Text("The first photo is the one buyers see first.", style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
            }

            JytTextField(
                title, { title = it },
                label = { Text("Name") },
                placeholder = { Text("e.g. Kani Pashmina Shawl") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            JytTextField(
                price, { price = it.filter { c -> c.isDigit() || c == '.' || c == ',' } },
                label = { Text("Price ($currency)") },
                placeholder = { Text("e.g. 2500") },
                supportingText = { Text("What the buyer pays, including GST.") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            JytTextField(
                description, { description = it },
                label = { Text("Description (optional)") },
                placeholder = { Text("Fabric, size, how it is made") },
                minLines = 3,
                modifier = Modifier.fillMaxWidth(),
            )

            if (!showVariants) {
                JytTextButton(onClick = { showVariants = true }, enabled = !sending) {
                    Text("Comes in sizes or colours?")
                }
            } else {
                JytTextField(
                    sizes, { sizes = it },
                    label = { Text("Sizes (optional)") },
                    placeholder = { Text("S, M, L") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                JytTextField(
                    colours, { colours = it },
                    label = { Text("Colours (optional)") },
                    placeholder = { Text("Red, Indigo") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (hasVariants) {
                    val n = maxOf(AddProductForm.splitValues(sizes).size, 1) * maxOf(AddProductForm.splitValues(colours).size, 1)
                    Text(
                        "$n ${if (n == 1) "option" else "options"}, all at the same price. Stock per option is set on the web portal.",
                        style = JytText.xsmall,
                        color = JytTheme.colors.fgSubtle,
                    )
                }
            }
            if (!hasVariants) {
                JytTextField(
                    stock, { stock = it.filter { c -> c.isDigit() } },
                    label = { Text("In stock (optional)") },
                    placeholder = { Text("e.g. 10") },
                    supportingText = { Text("Leave empty if you make to order: it stays available to buy.") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            Spacer(Modifier.height(JytSpacing.sm))
        }

        Column(Modifier.padding(JytSpacing.gutter), verticalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
            error?.let { Text(it, style = JytText.small, color = JytTheme.colors.fgError) }
            JytPrimaryButton(
                onClick = { submit() },
                enabled = !sending && store != null,
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (sending) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp, color = JytTheme.colors.fgOnColor)
                } else {
                    Text("Add product")
                }
            }
            Text(
                "It goes live in your store straight away.",
                style = JytText.xsmall,
                color = JytTheme.colors.fgSubtle,
                modifier = Modifier.align(Alignment.CenterHorizontally),
            )
        }
    }

    if (showMediaSource) {
        MediaSourceSheet(capture = capture, onDismiss = { showMediaSource = false }, multiple = true)
    }
}
