package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** #2909 — albums JYT asked this partner about: per piece, hand-spun or
 *  mill-spun and the wholesale / retail ₹ range. Same shapes as the web page
 *  (`/partners/album-review-links`, signed in). */
@Serializable
data class AlbumReviewSummary(
    val id: String,
    val label: String? = null,
    val usable: Boolean = false,
    @SerialName("expires_at") val expiresAt: String? = null,
    @SerialName("folder_name") val folderName: String? = null,
    @SerialName("photo_count") val photoCount: Int = 0,
    @SerialName("piece_count") val pieceCount: Int = 0,
    @SerialName("answered_cards") val answeredCards: Int = 0,
    @SerialName("cover_url") val coverUrl: String? = null,
)

@Serializable
data class AlbumReviewListResponse(
    @SerialName("album_reviews") val albumReviews: List<AlbumReviewSummary> = emptyList(),
)

@Serializable
data class AlbumReviewHeader(
    val id: String? = null,
    val label: String? = null,
    val usable: Boolean = false,
    @SerialName("expires_at") val expiresAt: String? = null,
    @SerialName("folder_name") val folderName: String? = null,
)

@Serializable
data class AlbumPhoto(val id: String, val url: String, val name: String? = null)

@Serializable
data class AlbumAnswer(
    val spinning: String? = null,
    @SerialName("wholesale_min") val wholesaleMin: Double? = null,
    @SerialName("wholesale_max") val wholesaleMax: Double? = null,
    @SerialName("retail_min") val retailMin: Double? = null,
    @SerialName("retail_max") val retailMax: Double? = null,
    val note: String? = null,
)

@Serializable
data class AlbumCard(
    val key: String,
    val photos: List<AlbumPhoto> = emptyList(),
    val answered: Boolean = false,
    val answer: AlbumAnswer? = null,
)

@Serializable
data class AlbumReviewDetail(
    val review: AlbumReviewHeader = AlbumReviewHeader(),
    @SerialName("photo_count") val photoCount: Int = 0,
    val cards: List<AlbumCard> = emptyList(),
    @SerialName("answered_cards") val answeredCards: Int = 0,
)

@Serializable
data class SaveAlbumCardBody(
    @SerialName("media_file_ids") val mediaFileIds: List<String>,
    val spinning: String? = null,
    @SerialName("wholesale_min") val wholesaleMin: String? = null,
    @SerialName("wholesale_max") val wholesaleMax: String? = null,
    @SerialName("retail_min") val retailMin: String? = null,
    @SerialName("retail_max") val retailMax: String? = null,
    val note: String? = null,
)

/** What the partner is typing for one piece. Prices stay text, as typed. */
@Serializable
data class AlbumDraft(
    val spinning: String? = null,
    val wholesaleMin: String = "",
    val wholesaleMax: String = "",
    val retailMin: String = "",
    val retailMax: String = "",
    val note: String = "",
)

/** Pure rules shared by the screen; unit-tested. */
object AlbumReviewRules {
    val SPINNING = listOf(
        Triple("hand_spun", "Hand-spun", "हाथ से काता"),
        Triple("mill_spun", "Mill-spun", "मशीन से काता"),
        Triple("not_sure", "Not sure", "पता नहीं"),
    )

    /** Rupees as typed: digits only, no paise. */
    fun digits(s: String): String = s.filter { it.isDigit() }.take(9)

    private fun whole(v: Double?): String = v?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() } ?: ""

    fun draftOf(a: AlbumAnswer?): AlbumDraft = AlbumDraft(
        spinning = a?.spinning,
        wholesaleMin = whole(a?.wholesaleMin),
        wholesaleMax = whole(a?.wholesaleMax),
        retailMin = whole(a?.retailMin),
        retailMax = whole(a?.retailMax),
        note = a?.note.orEmpty(),
    )

    fun bodyOf(ids: List<String>, d: AlbumDraft) = SaveAlbumCardBody(
        mediaFileIds = ids,
        spinning = d.spinning,
        wholesaleMin = d.wholesaleMin.trim().ifEmpty { null },
        wholesaleMax = d.wholesaleMax.trim().ifEmpty { null },
        retailMin = d.retailMin.trim().ifEmpty { null },
        retailMax = d.retailMax.trim().ifEmpty { null },
        note = d.note.trim().ifEmpty { null },
    )

    fun isDirty(card: AlbumCard, d: AlbumDraft): Boolean = draftOf(card.answer) != d

    /** Start at the remembered piece (found by photo, so clubbing keeps it), else the first unanswered. */
    fun startIndex(cards: List<AlbumCard>, photoId: String?): Int {
        if (cards.isEmpty()) return 0
        if (photoId != null) {
            val at = cards.indexOfFirst { c -> c.photos.any { it.id == photoId } }
            if (at >= 0) return at
        }
        return cards.indexOfFirst { !it.answered }.takeIf { it >= 0 } ?: 0
    }

    fun nextUnanswered(cards: List<AlbumCard>, from: Int): Int? =
        (from + 1 until cards.size).firstOrNull { !cards[it].answered }
            ?: (0 until from).firstOrNull { !cards[it].answered }

    /** 125000 → "1,25,000": lakh grouping, the same on every phone. */
    fun indian(n: Long): String {
        val s = kotlin.math.abs(n).toString()
        if (s.length <= 3) return (if (n < 0) "-" else "") + s
        val head = s.dropLast(3)
        val grouped = head.reversed().chunked(2).joinToString(",").reversed()
        return (if (n < 0) "-" else "") + grouped + "," + s.takeLast(3)
    }

    fun rupees(lo: Double?, hi: Double?): String {
        fun f(n: Double) = "₹" + indian(n.toLong())
        return when {
            lo != null && hi != null -> if (lo == hi) f(lo) else "${f(lo)}–${f(hi)}"
            lo != null -> "from ${f(lo)}"
            hi != null -> "up to ${f(hi)}"
            else -> "–"
        }
    }
}
