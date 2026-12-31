package com.jyt.partner.ui

import android.net.Uri
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.AddMaterialBody
import com.jyt.partner.models.AddMaterialForm
import com.jyt.partner.models.AddMaterialRequest
import com.jyt.partner.models.CatalogMaterialRow
import com.jyt.partner.models.LocalMaterialDraft
import com.jyt.partner.models.PartnerException
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.ByteArrayInputStream

private class SpecRowState {
    val key = java.util.UUID.randomUUID().toString()
    var name by mutableStateOf("")
    var value by mutableStateOf("")
}

/**
 * Add a material to a run or a design: one from the catalog, or one from
 * the partner's own shelf that we don't list yet. [onSubmit] sends the body
 * and returns the confirmation line; it throws on failure, and the sheet
 * keeps everything typed and shows why. [priced] tells it whether a price
 * was entered (the confirmation mentions approval only then).
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun AddMaterialSheet(
    /** "this run" / "this design" — used in the heading. */
    target: String,
    onSubmit: suspend (body: AddMaterialBody, priced: Boolean) -> String,
    onDone: (confirmation: String) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    // 0 = my own material (the main use), 1 = from catalog.
    var mode by rememberSaveable { mutableStateOf(0) }

    // Shared
    var plannedQuantity by rememberSaveable { mutableStateOf("") }
    var note by rememberSaveable { mutableStateOf("") }

    // Catalog
    var query by rememberSaveable { mutableStateOf("") }
    var results by remember { mutableStateOf<List<CatalogMaterialRow>>(emptyList()) }
    var searching by remember { mutableStateOf(false) }
    var searchError by remember { mutableStateOf<String?>(null) }
    var chosenId by rememberSaveable { mutableStateOf<String?>(null) }
    var chosenName by rememberSaveable { mutableStateOf<String?>(null) }

    // Own material
    var name by rememberSaveable { mutableStateOf("") }
    var materialType by rememberSaveable { mutableStateOf("") }
    var color by rememberSaveable { mutableStateOf("") }
    var composition by rememberSaveable { mutableStateOf("") }
    var unit by rememberSaveable { mutableStateOf("Meter") }
    var price by rememberSaveable { mutableStateOf("") }
    // A new price is in the store's currency.
    var currency by rememberSaveable { mutableStateOf("INR") }
    LaunchedEffect(Unit) { currency = PartnerApi.get(context).newAmountCurrency() }
    var showMore by rememberSaveable { mutableStateOf(false) }
    var width by rememberSaveable { mutableStateOf("") }
    var weight by rememberSaveable { mutableStateOf("") }
    var grade by rememberSaveable { mutableStateOf("") }
    var description by rememberSaveable { mutableStateOf("") }
    var onHand by rememberSaveable { mutableStateOf("") }
    val specs = remember { mutableStateListOf<SpecRowState>() }
    val newPhotos = remember { mutableStateListOf<Uri>() }
    // Uploaded already, so a retry after a failed send uploads only what's missing.
    val uploaded = remember { mutableMapOf<Uri, String>() }
    var showMediaSource by remember { mutableStateOf(false) }

    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    val capture = rememberMediaCapture(
        onMedia = { newPhotos.add(it) },
        onError = { error = it },
        onMultiple = { newPhotos.addAll(it) },
    )

    // Search as they type, a beat after the last key.
    LaunchedEffect(mode, query) {
        if (mode != 1) return@LaunchedEffect
        delay(300)
        searching = true
        try {
            results = PartnerApi.get(context).materialCatalog(query = query).inventoryItems
                .filter { it.itemId != null }
            searchError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            searchError = e.message ?: "Couldn't load materials."
        } finally {
            searching = false
        }
    }

    suspend fun uploadPhotos(): List<String> {
        val api = PartnerApi.get(context)
        val urls = mutableListOf<String>()
        for (uri in newPhotos) {
            val url = uploaded[uri] ?: run {
                val part = readPart(context, uri) ?: return@run null
                val file = PartnerApi.FolderUploadInput(
                    name = part.filename,
                    mimeType = part.mimeType,
                    size = part.bytes.size.toLong(),
                ) { ByteArrayInputStream(part.bytes) }
                try {
                    api.uploadToStorage(file).also { uploaded[uri] = it }
                } catch (e: PartnerException.Http) {
                    throw IllegalStateException("A photo could not be uploaded. Try again, or remove that photo.", e)
                }
            }
            if (url != null) urls += url
        }
        return urls
    }

    fun submit() {
        if (sending) return
        error = null
        scope.launch {
            sending = true
            try {
                val draft = LocalMaterialDraft(
                    name = name,
                    description = description,
                    composition = composition,
                    materialType = materialType,
                    color = color,
                    unitOfMeasure = unit,
                    width = width,
                    weight = weight,
                    grade = grade,
                    specifications = specs.map { it.name to it.value },
                    pricePerUnit = price,
                    currency = currency,
                    quantityOnHand = onHand,
                )
                // Check the form BEFORE uploading any photo.
                val firstPass = if (mode == 1) {
                    AddMaterialForm.forCatalog(chosenId, plannedQuantity, note)
                } else {
                    AddMaterialForm.forLocal(draft, plannedQuantity, note)
                }
                val request = if (firstPass is AddMaterialRequest.Ready && mode == 0 && newPhotos.isNotEmpty()) {
                    AddMaterialForm.forLocal(draft.copy(photos = uploadPhotos()), plannedQuantity, note)
                } else firstPass
                when (request) {
                    is AddMaterialRequest.Invalid -> error = request.message
                    is AddMaterialRequest.Ready -> {
                        val priced = request.body.material?.pricePerUnit != null
                        onDone(onSubmit(request.body, priced))
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = e.message ?: "Couldn't add the material. Please try again."
            } finally {
                sending = false
            }
        }
    }

    ModalBottomSheet(
        onDismissRequest = { if (!sending) onDismiss() },
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    ) {
        Column(
            Modifier
                .navigationBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Add material to $target", fontWeight = FontWeight.SemiBold, fontSize = 18.sp)

            val modes = listOf("My own material", "From catalog")
            SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
                modes.forEachIndexed { index, label ->
                    SegmentedButton(
                        selected = mode == index,
                        onClick = { mode = index; error = null },
                        shape = SegmentedButtonDefaults.itemShape(index, modes.size),
                    ) { Text(label, fontSize = 13.sp) }
                }
            }

            if (mode == 1) {
                JytTextField(
                    query, { query = it },
                    label = { Text("Search materials") },
                    placeholder = { Text("Name, colour or code") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                when {
                    searching && results.isEmpty() -> Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                        Text("Searching…", fontSize = 13.sp)
                    }
                    searchError != null -> Text(
                        "Couldn't load materials: $searchError",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.error,
                    )
                    results.isEmpty() -> Text(
                        if (query.isBlank()) "No materials yet." else "Nothing found. Try another word, or add it as your own material.",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    else -> Column {
                        results.forEach { row ->
                            val selected = row.itemId == chosenId
                            ClickableRow(onClick = { chosenId = row.itemId; chosenName = row.displayName }) {
                                Icon(
                                    if (selected) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
                                    contentDescription = null,
                                    tint = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(20.dp),
                                )
                                Spacer(Modifier.size(10.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(row.displayName, fontWeight = FontWeight.Medium)
                                    row.details.takeIf { it.isNotEmpty() }?.let {
                                        Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                }
                            }
                        }
                    }
                }
                chosenName?.let { Text("Chosen: $it", fontSize = 13.sp, fontWeight = FontWeight.Medium) }
            } else {
                JytTextField(name, { name = it }, label = { Text("Name (e.g. Matty Cotton)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                JytTextField(materialType, { materialType = it }, label = { Text("Type (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    AddMaterialForm.MATERIAL_TYPES.forEach { t ->
                        ChoiceChip(t, selected = materialType.equals(t, ignoreCase = true)) {
                            materialType = if (materialType.equals(t, ignoreCase = true)) "" else t
                        }
                    }
                }
                JytTextField(color, { color = it }, label = { Text("Colour (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                JytTextField(composition, { composition = it }, label = { Text("Composition (e.g. 100% cotton)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Text("Unit", fontWeight = FontWeight.Medium, fontSize = 13.sp)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    AddMaterialForm.UNITS.forEach { u ->
                        ChoiceChip(u, selected = unit == u) { unit = u }
                    }
                }
                JytTextField(
                    price, { price = decimalOnly(it) },
                    label = { Text("Your price per ${unit.lowercase()} in $currency (optional)") },
                    supportingText = { Text("Your price is sent for approval. It changes no cost or payment until approved.") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                JytTextButton(onClick = { showMore = !showMore }) {
                    Text(if (showMore) "Fewer details" else "More details (size, weight, photos…)")
                }
                if (showMore) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        JytTextField(width, { width = it }, label = { Text("Width") }, singleLine = true, modifier = Modifier.weight(1f))
                        JytTextField(weight, { weight = it }, label = { Text("Weight / GSM") }, singleLine = true, modifier = Modifier.weight(1f))
                    }
                    JytTextField(grade, { grade = it }, label = { Text("Grade") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    JytTextField(
                        onHand, { onHand = decimalOnly(it) },
                        label = { Text("How much you have (${unit.lowercase()})") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    JytTextField(description, { description = it }, label = { Text("Description") }, minLines = 2, modifier = Modifier.fillMaxWidth())

                    Text("Other details", fontWeight = FontWeight.Medium, fontSize = 13.sp)
                    specs.forEach { spec ->
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            JytTextField(spec.name, { spec.name = it }, placeholder = { Text("e.g. Weave") }, singleLine = true, modifier = Modifier.weight(1f))
                            JytTextField(spec.value, { spec.value = it }, placeholder = { Text("e.g. Plain") }, singleLine = true, modifier = Modifier.weight(1f))
                            IconButton(onClick = { specs.remove(spec) }) {
                                Icon(Icons.Filled.Close, contentDescription = "Remove detail")
                            }
                        }
                    }
                    JytTextButton(onClick = { specs.add(SpecRowState()) }) { Text("Add a detail") }

                    if (newPhotos.isNotEmpty()) {
                        Row(
                            Modifier.horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            newPhotos.forEach { uri ->
                                AsyncImage(
                                    model = uri,
                                    contentDescription = null,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.size(56.dp).clip(RoundedCornerShape(6.dp)),
                                )
                            }
                        }
                    }
                    JytSecondaryButton(onClick = { showMediaSource = true }) {
                        Icon(Icons.Filled.PhotoCamera, contentDescription = null)
                        Text("Add photo", modifier = Modifier.padding(start = 6.dp))
                    }
                }
            }

            JytTextField(
                plannedQuantity, { plannedQuantity = decimalOnly(it) },
                label = { Text("Quantity needed (optional)") },
                placeholder = { Text("e.g. 2.5") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            JytTextField(
                note, { note = it.take(AddMaterialForm.NOTE_MAX) },
                label = { Text("Note (optional)") },
                minLines = 2,
                modifier = Modifier.fillMaxWidth(),
            )

            error?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                JytTextButton(onClick = onDismiss, enabled = !sending) { Text("Cancel") }
                JytPrimaryButton(
                    onClick = { submit() },
                    enabled = !sending,
                    modifier = Modifier.weight(1f),
                ) {
                    if (sending) {
                        CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    } else {
                        Text("Add material")
                    }
                }
            }
        }
    }

    if (showMediaSource) {
        MediaSourceSheet(capture = capture, onDismiss = { showMediaSource = false }, multiple = true)
    }
}

@Composable
private fun ChoiceChip(label: String, selected: Boolean, onClick: () -> Unit) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = { Text(label) },
        colors = FilterChipDefaults.filterChipColors(
            containerColor = JytTheme.colors.bgBase,
            labelColor = JytTheme.colors.fgSubtle,
            selectedContainerColor = JytTheme.colors.tagNeutral.bg,
            selectedLabelColor = JytTheme.colors.fgBase,
        ),
    )
}
