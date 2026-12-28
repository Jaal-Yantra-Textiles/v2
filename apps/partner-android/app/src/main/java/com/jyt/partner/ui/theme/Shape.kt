package com.jyt.partner.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.ui.unit.dp

/** Medusa UI uses Tailwind's default radii: rounded-sm 2px (status dots),
 *  rounded 4px, rounded-md 6px (buttons, inputs, badges), rounded-lg 8px
 *  (containers / cards), rounded-xl 12px (modals and drawers). */
object JytRadius {
    val sm = 2.dp
    val base = 4.dp
    val md = 6.dp
    val lg = 8.dp
    val xl = 12.dp
}

object JytShape {
    val sm = RoundedCornerShape(JytRadius.sm)
    val base = RoundedCornerShape(JytRadius.base)
    val control = RoundedCornerShape(JytRadius.md) // buttons, inputs, badges
    val container = RoundedCornerShape(JytRadius.xl) // cards: 12dp, soft (#3041 slice 4)
    val modal = RoundedCornerShape(JytRadius.xl)
    val sheet = RoundedCornerShape(topStart = JytRadius.xl, topEnd = JytRadius.xl)
}

val JytShapes = Shapes(
    extraSmall = RoundedCornerShape(JytRadius.md), // text fields, menus
    small = RoundedCornerShape(JytRadius.md), // chips, snackbars
    medium = RoundedCornerShape(JytRadius.xl), // cards (#3041 slice 4)
    large = RoundedCornerShape(JytRadius.xl), // sheets, FABs
    extraLarge = RoundedCornerShape(JytRadius.xl), // dialogs, bottom sheets
)
