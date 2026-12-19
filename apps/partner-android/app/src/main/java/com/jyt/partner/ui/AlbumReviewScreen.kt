package com.jyt.partner.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.SubcomposeAsyncImage
import coil.request.ImageRequest
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.AlbumCard
import com.jyt.partner.models.AlbumDraft
import com.jyt.partner.models.AlbumReviewDetail
import com.jyt.partner.models.AlbumReviewRules
import com.jyt.partner.models.AlbumReviewSummary
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json

/**
 * #2909 — photos JYT asked this partner about. For each piece: hand-spun or
 * mill-spun, and the wholesale and retail ₹ range per piece. The same review
 * the WhatsApp link opens on the web, signed in here.
 */

// ── Remember where they were, and what they typed, across app restarts ─────

private object AlbumProgress {
    private val json = Json { ignoreUnknownKeys = true }
    private fun prefs(c: Context) = c.getSharedPreferences("album_review_progress", Context.MODE_PRIVATE)

    fun piece(c: Context, linkId: String): String? = prefs(c).getString("piece:$linkId", null)
    fun setPiece(c: Context, linkId: String, photoId: String) =
        prefs(c).edit().putString("piece:$linkId", photoId).apply()

    fun draft(c: Context, linkId: String, cardKey: String): AlbumDraft? =
        prefs(c).getString("draft:$linkId:$cardKey", null)?.let {
            runCatching { json.decodeFromString(AlbumDraft.serializer(), it) }.getOrNull()
        }

    fun setDraft(c: Context, linkId: String, cardKey: String, d: AlbumDraft?) {
        val e = prefs(c).edit()
        if (d == null) e.remove("draft:$linkId:$cardKey")
        else e.putString("draft:$linkId:$cardKey", json.encodeToString(AlbumDraft.serializer(), d))
        e.apply()
    }
}

// ── Home entry: open albums waiting for an answer ──────────────────────────

/** A card on Home listing albums still open. Shows nothing when there are none. */
@Composable
fun AlbumReviewsHomeCard(refreshKey: Int, onOpen: (String) -> Unit) {
    val context = LocalContext.current
    var reviews by remember { mutableStateOf<List<AlbumReviewSummary>>(emptyList()) }
    LaunchedEffect(refreshKey) {
        reviews = try {
            PartnerApi.get(context).albumReviews().albumReviews.filter { it.usable }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            emptyList() // Home must not fail over this
        }
    }
    if (reviews.isEmpty()) return
    JytCard(Modifier.fillMaxWidth()) {
        Text(
            "Photos to look at",
            style = JytText.h3,
            color = JytTheme.colors.fgBase,
            modifier = Modifier.padding(start = JytSpacing.cardPadding, end = JytSpacing.cardPadding, top = JytSpacing.md),
        )
        reviews.forEachIndexed { i, r ->
            if (i > 0) JytDivider()
            JytListRow(
                title = r.label ?: r.folderName ?: "Photos",
                subtitle = "${r.answeredCards} of ${r.pieceCount} pieces answered · spinning and price",
                leading = { AlbumCover(r.coverUrl) },
                trailing = {
                    JytBadge(
                        if (r.answeredCards >= r.pieceCount && r.pieceCount > 0) "Done" else "Open",
                        if (r.answeredCards >= r.pieceCount && r.pieceCount > 0) JytBadgeColor.GREEN else JytBadgeColor.BLUE,
                    )
                },
                onClick = { onOpen(r.id) },
            )
        }
    }
}

@Composable
private fun AlbumCover(url: String?) {
    Box(
        Modifier.size(44.dp).clip(RoundedCornerShape(8.dp)).background(JytTheme.colors.bgSubtle),
        contentAlignment = Alignment.Center,
    ) {
        if (url == null) {
            Icon(Icons.Filled.PhotoLibrary, contentDescription = null, tint = JytTheme.colors.fgMuted)
        } else {
            LoadingPhoto(url, Modifier.fillMaxSize(), ContentScale.Crop)
        }
    }
}

/** A photo with a breathing grey block until it loads, and a retry if it fails. */
@Composable
private fun LoadingPhoto(url: String, modifier: Modifier, scale: ContentScale, onClick: (() -> Unit)? = null) {
    val context = LocalContext.current
    var attempt by remember(url) { mutableIntStateOf(0) }
    SubcomposeAsyncImage(
        model = ImageRequest.Builder(context).data(url).setParameter("attempt", attempt).crossfade(true).build(),
        contentDescription = "Photo",
        contentScale = scale,
        modifier = modifier.then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier),
        loading = { SkeletonBox(Modifier.fillMaxSize(), height = 9999.dp, shape = RoundedCornerShape(0.dp)) },
        error = {
            Box(Modifier.fillMaxSize().clickable { attempt++ }, contentAlignment = Alignment.Center) {
                Text("Photo did not load. Tap to try again.", style = JytText.xsmall, color = Color.White)
            }
        },
    )
}

// ── The review ─────────────────────────────────────────────────────────────

@Composable
fun AlbumReviewScreen(linkId: String, onBack: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var detail by remember { mutableStateOf<AlbumReviewDetail?>(null) }
    var loadError by remember { mutableStateOf<String?>(null) }

    suspend fun load() {
        try {
            detail = PartnerApi.get(context).albumReview(linkId)
            loadError = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (detail == null) loadError = e.message ?: "Couldn't load the photos."
        }
    }
    LaunchedEffect(linkId) { load() }

    Scaffold(
        topBar = {
            JytTopBar(
                title = { Text(detail?.review?.label ?: "Photos", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
        containerColor = JytTheme.colors.bgSubtle,
    ) { padding ->
        val d = detail
        Box(Modifier.padding(padding).fillMaxSize()) {
            when {
                d == null && loadError != null -> ErrorState("Couldn't load the photos", loadError.orEmpty()) {
                    scope.launch { load() }
                }
                d == null -> DetailSkeleton()
                !d.review.usable -> Message("This has closed", "Thank you. Ask JYT if you have more to tell.")
                d.cards.isEmpty() -> Message("No photos yet", "There are no photos in this album yet.")
                else -> {
                    // Start where they left off (by photo), else the first unanswered piece.
                    val start = remember { AlbumReviewRules.startIndex(d.cards, AlbumProgress.piece(context, linkId)) }
                    val pager = rememberPagerState(initialPage = start) { d.cards.size }
                    ReviewBody(linkId, d, pager, onFresh = { detail = it })
                }
            }
        }
    }
}

@Composable
private fun Message(title: String, body: String) {
    Column(Modifier.fillMaxSize().padding(JytSpacing.xl), verticalArrangement = Arrangement.Center) {
        Text(title, style = JytText.h2, color = JytTheme.colors.fgBase)
        Text(body, style = JytText.small, color = JytTheme.colors.fgSubtle)
    }
}

@Composable
private fun ReviewBody(
    linkId: String,
    d: AlbumReviewDetail,
    pager: PagerState,
    onFresh: (AlbumReviewDetail) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val cards = d.cards
    // Typing not yet saved, per piece. Starts from what this phone remembered.
    val drafts = remember { mutableStateMapOf<String, AlbumDraft>() }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var flash by remember { mutableStateOf<String?>(null) }
    var photoIndex by remember { mutableIntStateOf(0) }
    var viewer by remember { mutableStateOf<Int?>(null) }

    fun draftFor(card: AlbumCard): AlbumDraft =
        drafts[card.key] ?: AlbumProgress.draft(context, linkId, card.key) ?: AlbumReviewRules.draftOf(card.answer)

    fun edit(card: AlbumCard, d2: AlbumDraft) {
        drafts[card.key] = d2
        AlbumProgress.setDraft(context, linkId, card.key, if (AlbumReviewRules.isDirty(card, d2)) d2 else null)
    }

    suspend fun persist(ids: List<String>, draft: AlbumDraft, clearKeys: List<String>): Boolean {
        saving = true
        error = null
        return try {
            val fresh = PartnerApi.get(context).saveAlbumCard(linkId, AlbumReviewRules.bodyOf(ids, draft))
            clearKeys.forEach { drafts.remove(it); AlbumProgress.setDraft(context, linkId, it, null) }
            onFresh(fresh)
            flash = "Saved"
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            error = e.message ?: "Could not save. Check your internet and try again."
            false
        } finally {
            saving = false
        }
    }

    // Leaving a piece with unsaved typing saves it, like the web page.
    val liveCards by rememberUpdatedState(cards)
    var lastPage by remember { mutableIntStateOf(pager.currentPage) }
    LaunchedEffect(pager) {
        snapshotFlow { pager.settledPage }.distinctUntilChanged().collect { page ->
            val left = liveCards.getOrNull(lastPage)
            if (left != null && page != lastPage) {
                val dl = draftFor(left)
                if (AlbumReviewRules.isDirty(left, dl)) {
                    persist(left.photos.map { it.id }, dl, listOf(left.key))
                }
            }
            lastPage = page
            photoIndex = 0
            error = null
            liveCards.getOrNull(page)?.photos?.firstOrNull()?.let { AlbumProgress.setPiece(context, linkId, it.id) }
        }
    }
    LaunchedEffect(flash) {
        if (flash != null) { kotlinx.coroutines.delay(1200); flash = null }
    }

    val index = pager.currentPage.coerceIn(0, cards.lastIndex)
    val card = cards[index]
    val draft = draftFor(card)
    val dirty = AlbumReviewRules.isDirty(card, draft)

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        // Progress
        Column(Modifier.padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.sm)) {
            Text(
                "For each piece: hand-spun or mill-spun, and your price range per piece.",
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
            )
            Row(Modifier.fillMaxWidth().padding(top = JytSpacing.xs)) {
                Text("Piece ${index + 1} of ${cards.size}", style = JytText.smallPlus, color = JytTheme.colors.fgBase, modifier = Modifier.weight(1f))
                Text(flash ?: "${d.answeredCards} answered", style = JytText.small, color = JytTheme.colors.fgSubtle)
            }
            LinearProgressIndicator(
                progress = { d.answeredCards.toFloat() / cards.size.coerceAtLeast(1) },
                modifier = Modifier.fillMaxWidth().padding(top = JytSpacing.xs),
            )
        }

        // The pieces: swipe sideways between them.
        HorizontalPager(
            state = pager,
            key = { cards[it].key },
            beyondViewportPageCount = 1, // the next photo is already loading
            modifier = Modifier.fillMaxWidth().height(420.dp),
        ) { page ->
            val c = cards[page]
            val shown = if (page == index) photoIndex.coerceIn(0, c.photos.lastIndex) else 0
            Box(Modifier.fillMaxSize().padding(horizontal = JytSpacing.gutter).clip(RoundedCornerShape(12.dp)).background(Color.Black)) {
                key(c.photos[shown].id) {
                    LoadingPhoto(c.photos[shown].url, Modifier.fillMaxSize(), ContentScale.Fit) { viewer = shown }
                }
                Row(Modifier.padding(JytSpacing.sm), horizontalArrangement = Arrangement.spacedBy(JytSpacing.xs)) {
                    if (c.answered) JytBadge("Answered", JytBadgeColor.GREEN)
                    if (c.photos.size > 1) JytBadge("${shown + 1} / ${c.photos.size} photos of this piece")
                }
            }
        }

        // Photos of this piece: tap to show, × to make it its own piece again.
        if (card.photos.size > 1) {
            LazyRow(
                Modifier.padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.sm),
                horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm),
            ) {
                itemsIndexed(card.photos, key = { _, p -> p.id }) { i, p ->
                    Box {
                        Box(
                            Modifier.size(64.dp).clip(RoundedCornerShape(8.dp))
                                .border(2.dp, if (i == photoIndex) JytTheme.colors.fgInteractive else Color.Transparent, RoundedCornerShape(8.dp)),
                        ) {
                            LoadingPhoto(p.url, Modifier.fillMaxSize(), ContentScale.Crop) { photoIndex = i }
                        }
                        IconButton(
                            onClick = {
                                if (!saving) scope.launch {
                                    persist(card.photos.filter { it.id != p.id }.map { it.id }, draft, listOf(card.key))
                                }
                            },
                            modifier = Modifier.align(Alignment.TopEnd).size(24.dp).background(Color.Black.copy(alpha = 0.55f), RoundedCornerShape(12.dp)),
                        ) {
                            Icon(Icons.Filled.Close, contentDescription = "Not the same piece", tint = Color.White, modifier = Modifier.size(14.dp))
                        }
                    }
                }
            }
        }

        // The answer for this piece.
        JytCard(Modifier.fillMaxWidth().padding(horizontal = JytSpacing.gutter, vertical = JytSpacing.sm)) {
            Column(Modifier.padding(JytSpacing.cardPadding), verticalArrangement = Arrangement.spacedBy(JytSpacing.md)) {
                Text("Spinning · कताई", style = JytText.smallPlus, color = JytTheme.colors.fgBase)
                Row(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm)) {
                    AlbumReviewRules.SPINNING.forEach { (value, label, hint) ->
                        val on = draft.spinning == value
                        Column(
                            Modifier.weight(1f).clip(RoundedCornerShape(8.dp))
                                .border(if (on) 2.dp else 1.dp, if (on) JytTheme.colors.fgInteractive else JytTheme.colors.borderBase, RoundedCornerShape(8.dp))
                                .background(if (on) JytTheme.colors.bgSubtle else JytTheme.colors.bgBase)
                                .clickable { edit(card, draft.copy(spinning = if (on) null else value)) }
                                .padding(vertical = JytSpacing.sm),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            Text(label, style = JytText.smallPlus, color = JytTheme.colors.fgBase)
                            Text(hint, style = JytText.xsmall, color = JytTheme.colors.fgSubtle)
                        }
                    }
                }
                PriceRange("Wholesale ₹ per piece · थोक", draft.wholesaleMin, draft.wholesaleMax) { lo, hi ->
                    edit(card, draft.copy(wholesaleMin = lo, wholesaleMax = hi))
                }
                PriceRange("Retail ₹ per piece · खुदरा", draft.retailMin, draft.retailMax) { lo, hi ->
                    edit(card, draft.copy(retailMin = lo, retailMax = hi))
                }
                JytTextField(
                    value = draft.note,
                    onValueChange = { edit(card, draft.copy(note = it.take(1000))) },
                    label = { Text("Note (optional)") },
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 2,
                )
                error?.let { Text(it, style = JytText.small, color = JytTheme.colors.fgError) }
                JytPrimaryButton(
                    enabled = !saving,
                    onClick = {
                        scope.launch {
                            val ok = !dirty || persist(card.photos.map { it.id }, draft, listOf(card.key))
                            if (ok) {
                                val next = AlbumReviewRules.nextUnanswered(cards, index) ?: (index + 1).coerceAtMost(cards.lastIndex)
                                lastPage = index // already saved; don't save again on the move
                                pager.animateScrollToPage(next)
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) { Text(if (saving) "Saving…" else "Save & next") }
                if (index > 0) {
                    JytSecondaryButton(
                        enabled = !saving,
                        onClick = {
                            val prev = cards[index - 1]
                            // Keep whichever answer exists, the previous piece's first.
                            val use = if (prev.answered) AlbumReviewRules.draftOf(prev.answer) else if (dirty || card.answered) draft else draftFor(prev)
                            scope.launch {
                                val ids = prev.photos.map { it.id } + card.photos.map { it.id }
                                if (persist(ids, use, listOf(prev.key, card.key))) {
                                    lastPage = index - 1
                                    pager.scrollToPage(index - 1)
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    ) { Text("Same piece as previous") }
                }
            }
        }
        Spacer(Modifier.height(JytSpacing.xl))
    }

    viewer?.let { start ->
        ImageViewer(urls = card.photos.map { it.url }, startIndex = start, onDismiss = { viewer = null })
    }
}

@Composable
private fun PriceRange(label: String, lo: String, hi: String, onChange: (String, String) -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(JytSpacing.xs)) {
        Text(label, style = JytText.smallPlus, color = JytTheme.colors.fgBase)
        Row(horizontalArrangement = Arrangement.spacedBy(JytSpacing.sm), verticalAlignment = Alignment.CenterVertically) {
            JytTextField(
                value = lo,
                onValueChange = { onChange(AlbumReviewRules.digits(it), hi) },
                placeholder = { Text("From") },
                prefix = { Text("₹") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.weight(1f),
            )
            Text("to", style = JytText.small, color = JytTheme.colors.fgSubtle)
            JytTextField(
                value = hi,
                onValueChange = { onChange(lo, AlbumReviewRules.digits(it)) },
                placeholder = { Text("To") },
                prefix = { Text("₹") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.weight(1f),
            )
        }
    }
}
