package com.jyt.partner

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import com.jyt.partner.ui.theme.DarkJytColors
import com.jyt.partner.ui.theme.LightJytColors
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * #3041 slice 4 — the brand palette stays readable (WCAG AA 4.5 for text).
 * Reads the real tokens, so a later colour swap that breaks AA goes red.
 * Keep in step with iOS ThemeTests.
 */
class ThemeContrastTest {
    private fun ratio(a: Color, b: Color): Double {
        val x = a.luminance().toDouble(); val y = b.luminance().toDouble()
        return (maxOf(x, y) + 0.05) / (minOf(x, y) + 0.05)
    }

    private fun aa(name: String, fg: Color, bg: Color, min: Double = 4.5) {
        val r = ratio(fg, bg)
        assertTrue("$name is ${"%.2f".format(r)}", r >= min)
    }

    @Test fun lightTextIsReadableOnCreamAndCards() {
        val c = LightJytColors
        for ((bgName, bg) in listOf("page" to c.bgSubtle, "card" to c.bgBase)) {
            aa("ink/$bgName", c.fgBase, bg)
            aa("subtle/$bgName", c.fgSubtle, bg)
            aa("muted/$bgName", c.fgMuted, bg)
            aa("link/$bgName", c.fgInteractive, bg)
        }
        aa("primary button", c.contrastFgPrimary, c.buttonInverted)
        aa("primary pressed", c.contrastFgPrimary, c.buttonInvertedPressed)
    }

    @Test fun darkTextIsReadable() {
        val c = DarkJytColors
        for ((bgName, bg) in listOf("page" to c.bgSubtle, "card" to c.bgBase)) {
            aa("ink/$bgName", c.fgBase, bg)
            aa("subtle/$bgName", c.fgSubtle, bg)
            aa("muted/$bgName", c.fgMuted, bg)
            aa("link/$bgName", c.fgInteractive, bg)
        }
        aa("primary button", c.contrastFgPrimary, c.buttonInverted)
    }

    /** Every filled surface that carries a label, light and dark. */
    @Test fun filledButtonLabelsAreReadable() {
        for ((mode, c) in listOf("light" to LightJytColors, "dark" to DarkJytColors)) {
            aa("$mode primary", c.contrastFgPrimary, c.buttonInverted)
            aa("$mode primary pressed", c.contrastFgPrimary, c.buttonInvertedPressed)
            aa("$mode interactive fill", c.fgOnColor, c.bgInteractive)
            // Theme.kt: onTertiary on tertiary (= fgInteractive).
            aa("$mode tertiary", if (c.isDark) c.bgSubtle else c.fgOnColor, c.fgInteractive)
        }
    }
}
