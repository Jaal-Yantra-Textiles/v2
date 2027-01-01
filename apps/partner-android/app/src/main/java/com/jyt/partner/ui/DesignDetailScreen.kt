package com.jyt.partner.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.AddMaterialForm
import com.jyt.partner.models.ApiDate
import com.jyt.partner.models.formatDate
import com.jyt.partner.models.DesignDetail
import com.jyt.partner.models.DesignNotes
import com.jyt.partner.models.DesignParcelRow
import com.jyt.partner.models.MoodboardBoardsResponse
import com.jyt.partner.models.ProductionRun
import kotlinx.coroutines.launch
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.async

/** A design — the DesignDetailView counterpart: overview, media gallery,
 *  moodboard images, colors, sizes, the matching production runs. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DesignDetailScreen(
    designId: String,
    onOpenRun: (String) -> Unit,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var design by remember { mutableStateOf<DesignDetail?>(null) }
    var runs by remember { mutableStateOf<List<ProductionRun>>(emptyList()) }
    // The design's parcels, from its plan. Empty for a design that is not this
    // partner's own (the plan is the owner's) or when the read failed.
    var parcels by remember { mutableStateOf<List<DesignParcelRow>>(emptyList()) }
    var boards by remember { mutableStateOf<MoodboardBoardsResponse?>(null) }
    // Full-screen photos: the list being browsed + where it opened.
    var viewer by remember { mutableStateOf<Pair<List<String>, Int>?>(null) }
    var loading by remember { mutableStateOf(true) }
    var pulling by remember { mutableStateOf(false) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var showAddMaterial by rememberSaveable { mutableStateOf(false) }
    var materialNotice by remember { mutableStateOf<String?>(null) }

    suspend fun load() = coroutineScope {
        loading = design == null
        try {
            val api = PartnerApi.get(context)
            val runsCall = async {
                runCatching { api.productionRuns(designId = designId).productionRuns }.getOrDefault(emptyList())
            }
            // A failed boards call falls back to the legacy blob on the design.
            val boardsCall = async { runCatching { api.designMoodboards(designId) }.getOrNull() }
            design = api.design(designId)
            runs = runsCall.await()
            boards = boardsCall.await()
            errorText = null
            if (design?.isOwner == true) {
                runCatching { api.designPlan(designId)?.parcels }.getOrNull()?.let { parcels = it }
            }
        } catch (e: Exception) {
            errorText = e.message
        }
        loading = false
    }

    LaunchedEffect(Unit) { load() }

    if (showAddMaterial) {
        AddMaterialSheet(
            target = "this design",
            onSubmit = { body, priced ->
                val response = PartnerApi.get(context).addDesignMaterial(designId, body)
                AddMaterialForm.designConfirmation(response, priced)
            },
            onDone = { confirmation ->
                showAddMaterial = false
                materialNotice = confirmation
                scope.launch { load() }
            },
            onDismiss = { showAddMaterial = false },
        )
    }

    materialNotice?.let { notice ->
        AlertDialog(
            onDismissRequest = { materialNotice = null },
            title = { Text("Material added") },
            text = { Text(notice) },
            confirmButton = { JytTextButton(onClick = { materialNotice = null }) { Text("OK") } },
        )
    }

    viewer?.let { (urls, index) ->
        ImageViewer(urls = urls, startIndex = index, onDismiss = { viewer = null })
    }

    // No Scaffold here: TopAppBar pads the status bar, this pads the navigation bar.
    Column(modifier = Modifier.fillMaxSize().navigationBarsPadding()) {
        JytTopBar(
            title = { Text(design?.name ?: "Design") },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                }
            },
        )

        val current = design
        when {
            loading -> DetailSkeleton()
            current == null -> Box(Modifier.fillMaxSize().padding(24.dp)) {
                ErrorState("Couldn't load this design", errorText ?: "") {
                    scope.launch { load() }
                }
            }
            else -> Refreshable(
                refreshing = pulling,
                onRefresh = {
                    scope.launch {
                        pulling = true
                        load()
                        pulling = false
                    }
                },
            ) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                item {
                    SectionCard("Overview") {
                        current.status?.let { StatRow("Status", it) }
                        current.designType?.let { StatRow("Design type", it) }
                        current.productType?.let { StatRow("Product type", it) }
                        current.conceptTheme?.let { StatRow("Concept", it) }
                        current.partnerInfo?.partnerStatus?.let {
                            StatRow("Your status", it.replace('_', ' '))
                        }
                        StatRow("Created", formatDate(ApiDate.parse(current.createdAt)))
                        current.estimatedCost?.value?.let {
                            StatRow(
                                "Estimated cost",
                                formatCurrency(it, current.costCurrency),
                            )
                        }
                        current.aestheticKeywords?.takeIf { it.isNotEmpty() }?.let {
                            Text(
                                "Keywords: ${it.joinToString(", ")}",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        current.description?.let {
                            Text(it, fontSize = 13.sp, modifier = Modifier.padding(top = 4.dp))
                        }
                        DesignNotes.toText(current.designerNotes)?.let {
                            Text(
                                it,
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                }

                item {
                    SectionCard("Media") {
                        val files = current.mediaFiles.orEmpty()
                        if (files.isEmpty()) {
                            Text(
                                "No media yet.",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        } else {
                            val urls = files.map { it.url }
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                itemsIndexed(files, key = { _, f -> f.url }) { i, file ->
                                    MediaThumb(file.url, size = 96.dp, corner = 10.dp) {
                                        viewer = urls to i
                                    }
                                }
                            }
                        }
                    }
                }

                // Moodboard images from every board this partner can see (#2017),
                // two per row at the photos' own 2:3 shape; tap one to zoom and swipe through.
                MoodboardBoardsResponse.images(boards, current.moodboard)
                    .takeIf { it.isNotEmpty() }
                    ?.let { images ->
                        item {
                            SectionCard("Moodboard") {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    images.chunked(2).forEachIndexed { row, pair ->
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            pair.forEachIndexed { col, url ->
                                                AsyncImage(
                                                    model = url,
                                                    contentDescription = "Moodboard image",
                                                    contentScale = ContentScale.Crop,
                                                    modifier = Modifier
                                                        .weight(1f)
                                                        .aspectRatio(2f / 3f)
                                                        .clip(RoundedCornerShape(10.dp))
                                                        .clickable { viewer = images to row * 2 + col },
                                                )
                                            }
                                            if (pair.size == 1) Spacer(Modifier.weight(1f))
                                        }
                                    }
                                }
                            }
                        }
                    }

                current.colors?.takeIf { it.isNotEmpty() }?.let { colors ->
                    item {
                        SectionCard("Colors") {
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                colors.forEach { color ->
                                    Column(
                                        horizontalAlignment = Alignment.CenterHorizontally,
                                        verticalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(40.dp)
                                                .clip(CircleShape)
                                                .background(
                                                    runCatching { Color(android.graphics.Color.parseColor(color.hexCode)) }
                                                        .getOrDefault(MaterialTheme.colorScheme.primary)
                                                ),
                                        )
                                        Text(color.name, fontSize = 11.sp)
                                    }
                                }
                            }
                        }
                    }
                }

                current.sizeSets?.takeIf { it.isNotEmpty() }?.let { sizes ->
                    item {
                        SectionCard("Sizes") {
                            sizes.forEach { size ->
                                Text("${size.sizeLabel}:", fontWeight = FontWeight.Medium)
                                size.measurements?.forEach { (point, value) ->
                                    Text(
                                        "  $point: ${value.value ?: "—"}",
                                        fontSize = 12.sp,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                }

                // The design's bill of materials — the inventory items linked to it.
                // Only the design's OWNER may add to it (the server refuses
                // anyone else); `is_owner` is derived server-side.
                val canAddMaterial = current.isOwner == true
                current.inventoryItems.orEmpty().takeIf { it.isNotEmpty() || canAddMaterial }?.let { materials ->
                    item {
                        SectionCard(
                            "Materials",
                            action = if (canAddMaterial) {
                                {
                                    JytTextButton(onClick = { showAddMaterial = true }) {
                                        Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Text("Add material", modifier = Modifier.padding(start = 4.dp))
                                    }
                                }
                            } else null,
                        ) {
                            if (materials.isEmpty()) {
                                Text(
                                    "No materials yet. Add what this design is made of.",
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            materials.forEach { material ->
                                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(material.displayName, fontWeight = FontWeight.Medium)
                                    listOfNotNull(
                                        material.sku?.takeIf { it.isNotBlank() && it != material.displayName },
                                        material.unitOfMeasure?.takeIf { it.isNotBlank() },
                                    ).takeIf { it.isNotEmpty() }?.let { details ->
                                        Text(
                                            details.joinToString(" · "),
                                            fontSize = 12.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                // Where each parcel of this design is. Hidden when there is none.
                if (parcels.isNotEmpty()) {
                    item {
                        SectionCard("Parcels") {
                            parcels.forEachIndexed { index, parcel ->
                                if (index > 0) {
                                    androidx.compose.material3.HorizontalDivider(Modifier.padding(vertical = 4.dp))
                                }
                                ParcelRow(
                                    title = parcel.title,
                                    caption = parcel.phase,
                                    status = parcel.status,
                                    courierLine = parcel.courierLine,
                                    link = parcel.link,
                                )
                            }
                        }
                    }
                }

                if (runs.isNotEmpty()) {
                    item {
                        SectionCard("Production runs") {
                            runs.forEach { run ->
                                ClickableRow(onClick = { onOpenRun(run.id) }) {
                                    RunStatusBadge(run.status ?: "")
                                    Spacer(Modifier.size(12.dp))
                                    Text(run.runType?.replaceFirstChar { it.uppercase() } ?: "Run")
                                    Spacer(Modifier.weight(1f))
                                    Icon(
                                        Icons.AutoMirrored.Filled.ArrowForward,
                                        contentDescription = null,
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    }
                }
            }
            }
        }
    }
}
