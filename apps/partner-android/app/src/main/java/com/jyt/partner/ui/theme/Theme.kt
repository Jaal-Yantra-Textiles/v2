package com.jyt.partner.ui.theme

import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable

// Partner web's look on Android: Medusa UI tokens (Color.kt), Inter at the
// Medusa type scale (Type.kt), Tailwind radii (Shape.kt). Material 3 stays
// underneath — its colour slots are mapped from the tokens below, so stock
// M3 components (and screens that only read MaterialTheme) match too.

private fun schemeFrom(c: JytColors): ColorScheme {
    val base = if (c.isDark) darkColorScheme() else lightColorScheme()
    return base.copy(
        // Primary = the brand indigo (#3041 slice 4): the primary button,
        // focus, the selected switch. Ink stays fg-base.
        primary = c.buttonInverted,
        onPrimary = c.contrastFgPrimary,
        primaryContainer = c.bgComponentHover,
        onPrimaryContainer = c.fgBase,
        inversePrimary = c.bgBase,
        secondary = c.fgSubtle,
        onSecondary = c.bgBase,
        // Selected chip / nav indicator: Medusa's neutral tag fill.
        secondaryContainer = c.tagNeutral.bg,
        onSecondaryContainer = c.fgBase,
        // Tertiary = the interactive blue (links, focus).
        tertiary = c.fgInteractive,
        // On dark the tertiary is the light link indigo: its label is the page ink.
        onTertiary = if (c.isDark) c.bgSubtle else c.fgOnColor,
        tertiaryContainer = c.bgHighlight,
        onTertiaryContainer = c.tagBlue.text,
        // Page = bg-subtle; cards/bars/sheets = bg-base.
        background = c.bgSubtle,
        onBackground = c.fgBase,
        surface = c.bgBase,
        onSurface = c.fgBase,
        surfaceVariant = c.bgComponentHover,
        onSurfaceVariant = c.fgSubtle,
        surfaceTint = c.bgBase, // no M3 tonal tint — Medusa surfaces are flat
        inverseSurface = c.buttonInverted,
        inverseOnSurface = c.fgOnColor,
        error = c.fgError,
        onError = c.fgOnColor,
        errorContainer = c.tagRed.bg,
        onErrorContainer = c.tagRed.text,
        outline = c.borderStrong,
        outlineVariant = c.borderBase,
        scrim = c.bgOverlay,
        surfaceBright = c.bgBase,
        surfaceDim = c.bgSubtle,
        surfaceContainerLowest = c.bgBase,
        surfaceContainerLow = c.bgBase, // bottom sheets
        surfaceContainer = c.bgBase, // navigation bar
        surfaceContainerHigh = c.bgBase, // dialogs, menus
        surfaceContainerHighest = c.bgSwitchOff, // switch track, filled fields
    )
}

private val LightScheme = schemeFrom(LightJytColors)
private val DarkScheme = schemeFrom(DarkJytColors)

/** The app theme: light or dark following the system, like partner web's
 *  theme toggle defaults to the OS. */
@Composable
fun JytTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    val colors = if (darkTheme) DarkJytColors else LightJytColors
    CompositionLocalProvider(LocalJytColors provides colors) {
        MaterialTheme(
            colorScheme = if (darkTheme) DarkScheme else LightScheme,
            typography = JytTypography,
            shapes = JytShapes,
            content = content,
        )
    }
}

/** The app root (MainActivity): the theme plus partner web's bg-subtle page
 *  behind every screen — screens without a Scaffold would otherwise show
 *  the light XML window background, white even in dark mode. */
@Composable
fun JytPartnerTheme(content: @Composable () -> Unit) = JytTheme {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background),
    ) { content() }
}

/** Token access: `JytTheme.colors.borderBase`, `JytTheme.text.smallPlus`. */
object JytTheme {
    val colors: JytColors
        @Composable @ReadOnlyComposable get() = LocalJytColors.current
    val text = JytText
    val spacing = JytSpacing
    val shape = JytShape
}
