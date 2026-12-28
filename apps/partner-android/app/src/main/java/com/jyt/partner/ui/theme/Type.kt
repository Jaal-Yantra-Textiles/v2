package com.jyt.partner.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.jyt.partner.R

// Inter, the same two cuts partner web bundles (apps/partner-ui/src/assets/fonts):
// Regular 400 and Medium 500. Medusa UI never goes heavier than 500, so the
// Medium file also answers SemiBold/Bold requests — an exact match means
// Compose never synthesises a fake bold over it.
val InterFamily = FontFamily(
    Font(R.font.inter_regular, FontWeight.Normal),
    Font(R.font.inter_medium, FontWeight.Medium),
    Font(R.font.inter_medium, FontWeight.SemiBold),
    Font(R.font.inter_medium, FontWeight.Bold),
)

private fun inter(size: Int, lineHeight: Double, weight: FontWeight) = TextStyle(
    fontFamily = InterFamily,
    fontWeight = weight,
    fontSize = size.sp,
    lineHeight = lineHeight.sp,
    letterSpacing = 0.sp,
)

/** Medusa UI's type scale (ui-preset typography.ts), rem × 16 = sp. "Plus"
 *  is the 500 weight; "compact" is the 20px line height used in controls. */
object JytText {
    // #3041 slice 4: headings one step larger (h1 18→22, h2 16→18).
    val h1 = inter(22, 30.0, FontWeight.SemiBold) // h1-core
    val h2 = inter(18, 26.0, FontWeight.SemiBold) // h2-core
    val h3 = inter(14, 20.0, FontWeight.Medium) // h3-core
    val large = inter(16, 25.6, FontWeight.Normal) // txt-large
    val largePlus = inter(16, 25.6, FontWeight.Medium)
    val medium = inter(14, 22.4, FontWeight.Normal) // txt-medium
    val mediumPlus = inter(14, 22.4, FontWeight.Medium)
    val small = inter(13, 20.8, FontWeight.Normal) // txt-small
    val smallPlus = inter(13, 20.8, FontWeight.Medium)
    val xsmall = inter(12, 19.2, FontWeight.Normal) // txt-xsmall
    val xsmallPlus = inter(12, 19.2, FontWeight.Medium)
    val compactMedium = inter(14, 20.0, FontWeight.Normal) // txt-compact-medium
    val compactMediumPlus = inter(14, 20.0, FontWeight.Medium)
    val compactSmall = inter(13, 20.0, FontWeight.Normal) // txt-compact-small
    val compactSmallPlus = inter(13, 20.0, FontWeight.Medium)
    val compactXsmall = inter(12, 20.0, FontWeight.Normal) // txt-compact-xsmall
    val compactXsmallPlus = inter(12, 20.0, FontWeight.Medium)
}

/** Material 3 slots filled from the Medusa scale, so every M3 component and
 *  every bare `Text` (bodyLarge) speaks Inter at Medusa sizes. */
val JytTypography = Typography(
    displayLarge = inter(40, 44.0, FontWeight.Medium), // h3-webs
    displayMedium = inter(32, 38.0, FontWeight.Medium),
    displaySmall = inter(24, 30.0, FontWeight.Medium), // h4-webs / h1-docs
    headlineLarge = inter(24, 30.0, FontWeight.Medium),
    headlineMedium = inter(20, 28.0, FontWeight.Medium),
    headlineSmall = JytText.h1,
    titleLarge = JytText.h1, // top bars, dialog titles
    titleMedium = JytText.h2,
    titleSmall = JytText.h3,
    bodyLarge = JytText.medium, // the default Text style + text fields
    bodyMedium = JytText.small,
    bodySmall = JytText.xsmall,
    labelLarge = JytText.compactMediumPlus, // buttons
    labelMedium = JytText.compactXsmallPlus, // chips
    labelSmall = inter(11, 16.0, FontWeight.Medium), // nav bar labels
)
