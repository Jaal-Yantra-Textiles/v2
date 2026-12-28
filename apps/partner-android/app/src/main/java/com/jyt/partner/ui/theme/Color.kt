package com.jyt.partner.ui.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

// Medusa UI colour tokens — the same CSS variables partner web (apps/partner-ui)
// gets from @medusajs/ui-preset 2.14.2 (src/theme/tokens/colors.ts). Names
// follow the CSS variable minus the leading "--": bg-subtle → bgSubtle.
// Dark values that are white-at-alpha in the preset are pre-blended over
// dark bg-base (#212124) so they stay opaque on Android surfaces.

/** One tag colour (Medusa Badge / StatusBadge): fill, text, border, dot/icon. */
@Immutable
data class TagColors(val bg: Color, val text: Color, val border: Color, val icon: Color)

@Immutable
data class JytColors(
    // Backgrounds
    val bgBase: Color,
    val bgSubtle: Color,
    val bgComponent: Color,
    val bgComponentHover: Color,
    val bgField: Color,
    val bgFieldComponent: Color,
    val bgDisabled: Color,
    val bgHighlight: Color,
    val bgInteractive: Color,
    val bgSwitchOff: Color,
    val bgOverlay: Color,
    // Foregrounds
    val fgBase: Color,
    val fgSubtle: Color,
    val fgMuted: Color,
    val fgDisabled: Color,
    val fgInteractive: Color,
    val fgError: Color,
    val fgOnColor: Color,
    val fgOnInverted: Color,
    // Borders
    val borderBase: Color,
    val borderStrong: Color,
    val borderInteractive: Color,
    val borderError: Color,
    val borderDanger: Color,
    // Buttons
    val buttonInverted: Color,
    val buttonInvertedPressed: Color,
    val buttonNeutral: Color,
    val buttonNeutralPressed: Color,
    val buttonDanger: Color,
    val buttonDangerPressed: Color,
    val buttonTransparentPressed: Color,
    val contrastFgPrimary: Color,
    // Tags (badges)
    val tagNeutral: TagColors,
    val tagBlue: TagColors,
    val tagGreen: TagColors,
    val tagOrange: TagColors,
    val tagRed: TagColors,
    val tagPurple: TagColors,
    val isDark: Boolean,
)

// #3041 slice 4 — the warm textile brand (founder 2026-12-28: indigo-dye
// blue). Cream page, white cards, warm ink; ONE brand colour, indigo
// #2B3A67, only for primary buttons, links and the unread dot. Contrast
// (WCAG AA ≥ 4.5): ink/cream 15.9, subtle/cream 7.0, muted/cream 5.0,
// indigo/cream 10.2, white/indigo 11.0; dark: link #9FB0E3 7.6,
// white on #3A4C85 8.2, muted 4.6. Tags keep their own hues.
val LightJytColors = JytColors(
    bgBase = Color(0xFFFFFFFF),
    bgSubtle = Color(0xFFFAF6EF),
    bgComponent = Color(0xFFF6F1E8),
    bgComponentHover = Color(0xFFF0EADF),
    bgField = Color(0xFFFBF8F3),
    bgFieldComponent = Color(0xFFFFFFFF),
    bgDisabled = Color(0xFFF0EADF),
    bgHighlight = Color(0xFFE8ECF6),
    bgInteractive = Color(0xFF2B3A67),
    bgSwitchOff = Color(0xFFE3DCCF),
    bgOverlay = Color(0x6618181B),
    fgBase = Color(0xFF1F1B16),
    fgSubtle = Color(0xFF5B5348),
    fgMuted = Color(0xFF71695D),
    fgDisabled = Color(0xFFA69D90),
    fgInteractive = Color(0xFF2B3A67),
    fgError = Color(0xFFE11D48),
    fgOnColor = Color(0xFFFFFFFF),
    fgOnInverted = Color(0xFFFFFFFF),
    borderBase = Color(0xFFE7E1D6),
    borderStrong = Color(0xFFD8D0C2),
    borderInteractive = Color(0xFF2B3A67),
    borderError = Color(0xFFE11D48),
    borderDanger = Color(0xFFBE123C),
    buttonInverted = Color(0xFF2B3A67),
    buttonInvertedPressed = Color(0xFF1F2A4D),
    buttonNeutral = Color(0xFFFFFFFF),
    buttonNeutralPressed = Color(0xFFF0EADF),
    buttonDanger = Color(0xFFE11D48),
    buttonDangerPressed = Color(0xFF9F1239),
    buttonTransparentPressed = Color(0xFFF0EADF),
    contrastFgPrimary = Color(0xFFFFFFFF),
    tagNeutral = TagColors(Color(0xFFF4F4F5), Color(0xFF52525B), Color(0xFFE4E4E7), Color(0xFFA1A1AA)),
    tagBlue = TagColors(Color(0xFFDBEAFE), Color(0xFF1E40AF), Color(0xFFBFDBFE), Color(0xFF60A5FA)),
    tagGreen = TagColors(Color(0xFFD1FAE5), Color(0xFF065F46), Color(0xFFA7F3D0), Color(0xFF10B981)),
    tagOrange = TagColors(Color(0xFFFFEDD5), Color(0xFF9A3412), Color(0xFFFED7AA), Color(0xFFF97316)),
    tagRed = TagColors(Color(0xFFFFE4E6), Color(0xFF9F1239), Color(0xFFFECDD3), Color(0xFFF43F5E)),
    tagPurple = TagColors(Color(0xFFEDE9FE), Color(0xFF5B21B6), Color(0xFFDDD6FE), Color(0xFFA78BFA)),
    isDark = false,
)

val DarkJytColors = JytColors(
    bgBase = Color(0xFF202024),
    bgSubtle = Color(0xFF17171B),
    bgComponent = Color(0xFF27272A),
    bgComponentHover = Color(0xFF38383B), // white 10% over bg-base
    bgField = Color(0xFF2A2A2D), // white 4% over bg-base
    bgFieldComponent = Color(0xFF212124),
    bgDisabled = Color(0xFF27272A),
    bgHighlight = Color(0xFF1E2640),
    bgInteractive = Color(0xFF9FB0E3),
    bgSwitchOff = Color(0xFF3F3F46),
    bgOverlay = Color(0xB818181B),
    fgBase = Color(0xFFF2EEE6),
    fgSubtle = Color(0xFFB3ACA1),
    fgMuted = Color(0xFF8E877C),
    fgDisabled = Color(0xFF52525B),
    fgInteractive = Color(0xFF9FB0E3),
    fgError = Color(0xFFFB7185),
    fgOnColor = Color(0xFFFFFFFF),
    fgOnInverted = Color(0xFF18181B),
    borderBase = Color(0xFF333336), // white 8% over bg-base
    borderStrong = Color(0xFF444447), // white 16% over bg-base
    borderInteractive = Color(0xFF9FB0E3),
    borderError = Color(0xFFFB7185),
    borderDanger = Color(0xFFBE123C),
    buttonInverted = Color(0xFF3A4C85),
    buttonInvertedPressed = Color(0xFF2B3A67),
    buttonNeutral = Color(0xFF2A2A2D), // white 4% over bg-base
    buttonNeutralPressed = Color(0xFF3B3B3E), // white 12% over bg-base
    buttonDanger = Color(0xFF9F1239),
    buttonDangerPressed = Color(0xFFE11D48),
    buttonTransparentPressed = Color(0xFF3B3B3E),
    contrastFgPrimary = Color(0xFFFFFFFF),
    tagNeutral = TagColors(Color(0xFF333336), Color(0xFFD4D4D8), Color(0xFF2E2E31), Color(0xFF71717A)),
    tagBlue = TagColors(Color(0xFF172554), Color(0xFF93C5FD), Color(0xFF1E3A8A), Color(0xFF60A5FA)),
    tagGreen = TagColors(Color(0xFF022C22), Color(0xFF34D399), Color(0xFF064E3B), Color(0xFF10B981)),
    tagOrange = TagColors(Color(0xFF431407), Color(0xFFFDBA74), Color(0xFF7C2D12), Color(0xFFFB923C)),
    tagRed = TagColors(Color(0xFF4C0519), Color(0xFFFDA4AF), Color(0xFF881337), Color(0xFFFB7185)),
    tagPurple = TagColors(Color(0xFF2E1065), Color(0xFFC4B5FD), Color(0xFF5B21B6), Color(0xFFA78BFA)),
    isDark = true,
)

val LocalJytColors = staticCompositionLocalOf { LightJytColors }
