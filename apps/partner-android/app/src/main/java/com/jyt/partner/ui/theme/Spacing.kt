package com.jyt.partner.ui.theme

import androidx.compose.ui.unit.dp

/** Tailwind's 4px spacing scale as partner web uses it: px-6 py-4 inside a
 *  Container, gap-y-2/3 between rows, px-3 py-1.5 in a small button. On a
 *  phone the container gutter is 16dp (px-4) rather than the desktop px-6. */
object JytSpacing {
    val xxs = 2.dp // 0.5
    val xs = 4.dp // 1
    val sm = 8.dp // 2
    val md = 12.dp // 3
    val lg = 16.dp // 4
    val xl = 24.dp // 6
    val xxl = 32.dp // 8

    /** Page gutter (left/right of every card). */
    val gutter = 16.dp
    /** Padding inside a container/card. */
    val cardPadding = 16.dp
    /** Vertical gap between stacked list cards. */
    val listGap = 8.dp
}
