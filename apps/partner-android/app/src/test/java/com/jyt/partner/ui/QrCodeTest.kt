package com.jyt.partner.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** #3016 — the set-up QR code encodes the otpauth link on the phone. */
class QrCodeTest {
    private val url = "otpauth://totp/JYT:owner%40partner.test?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=JYT"

    @Test
    fun encodesASquareCodeWithItsFinderPatterns() {
        val m = assertNotNull(qrMatrix(url)).let { qrMatrix(url)!! }
        val n = m.size
        assertTrue("version ≥ 1", n >= 21 && (n - 17) % 4 == 0)
        m.forEach { assertEquals(n, it.size) }
        // The three finder squares: dark outer ring corners, light gap, dark centre.
        for ((ox, oy) in listOf(0 to 0, n - 7 to 0, 0 to n - 7)) {
            assertTrue(m[oy][ox] && m[oy + 6][ox + 6])
            assertTrue(!m[oy + 1][ox + 1])
            assertTrue(m[oy + 3][ox + 3])
        }
    }

    @Test
    fun sameTextSameCode() {
        val a = qrMatrix(url)!!
        val b = qrMatrix(url)!!
        assertTrue(a.indices.all { a[it].contentEquals(b[it]) })
    }
}
