package com.jyt.partner.models

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #2909 — the album review rules shared by the screen. */
class AlbumReviewRulesTest {
    private fun card(key: String, vararg ids: String, answered: Boolean = false, answer: AlbumAnswer? = null) =
        AlbumCard(key, ids.map { AlbumPhoto(it, "https://x/$it.jpg") }, answered, answer)

    @Test
    fun `prices keep digits only`() {
        assertEquals("4500", AlbumReviewRules.digits("₹4,500"))
        assertEquals("", AlbumReviewRules.digits("abc"))
    }

    @Test
    fun `a saved answer reads back as the same draft, so it is not dirty`() {
        val c = card("a", "a", answered = true, answer = AlbumAnswer("hand_spun", 4000.0, 5500.0, null, 11000.0, "soft"))
        val d = AlbumReviewRules.draftOf(c.answer)
        assertEquals("4000", d.wholesaleMin)
        assertEquals("", d.retailMin)
        assertFalse(AlbumReviewRules.isDirty(c, d))
        assertTrue(AlbumReviewRules.isDirty(c, d.copy(retailMin = "9000")))
    }

    @Test
    fun `empty boxes are sent as nothing, not as zero`() {
        val b = AlbumReviewRules.bodyOf(listOf("a", "b"), AlbumDraft(spinning = "mill_spun", wholesaleMin = " 300 "))
        assertEquals(listOf("a", "b"), b.mediaFileIds)
        assertEquals("300", b.wholesaleMin)
        assertNull(b.wholesaleMax)
        assertNull(b.note)
    }

    @Test
    fun `starts at the remembered photo even after clubbing, else the first open piece`() {
        val cards = listOf(card("a", "a", answered = true), card("b", "b", "c"), card("d", "d"))
        assertEquals(1, AlbumReviewRules.startIndex(cards, "c"))
        assertEquals(2, AlbumReviewRules.startIndex(cards, "d"))
        assertEquals(1, AlbumReviewRules.startIndex(cards, "gone"))
        assertEquals(0, AlbumReviewRules.startIndex(emptyList(), "a"))
        assertEquals(2, AlbumReviewRules.nextUnanswered(cards, 1))
        assertEquals(1, AlbumReviewRules.nextUnanswered(cards, 2))
    }

    @Test
    fun `rupee ranges read like the admin table`() {
        assertEquals("₹4,000–₹5,500", AlbumReviewRules.rupees(4000.0, 5500.0))
        assertEquals("from ₹1,25,000", AlbumReviewRules.rupees(125000.0, null))
        assertEquals("–", AlbumReviewRules.rupees(null, null))
        assertEquals("1,00,00,000", AlbumReviewRules.indian(10000000))
        assertEquals("999", AlbumReviewRules.indian(999))
    }
}
