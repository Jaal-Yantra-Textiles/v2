package com.jyt.partner.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import com.jyt.partner.models.InventoryOrderStatus
import com.jyt.partner.models.WorkStatus
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import com.jyt.partner.ui.theme.JytShape
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import androidx.compose.ui.text.style.TextAlign
import kotlin.math.roundToInt

// Shared status badges + thumbnails — the DesignComponents/StatusBadges
// counterpart, drawn as Medusa UI StatusBadges (DesignSystem.kt).

/** What a status means for the partner; StatusBadge turns it into partner
 *  web's dot colour: waiting on you, under way, done, stopped. */
enum class BadgeTone { ACTION, ACTIVE, DONE, MUTED }

/** Plain "2.5" / "3" text for editable quantity fields — never
 *  locale-formatted, so it round-trips through toDoubleOrNull cleanly. */
internal fun plainQuantity(value: Double): String =
    if (value == value.toLong().toDouble()) value.toLong().toString() else value.toString()

@Composable
fun WorkStatusBadge(status: WorkStatus) {
    val tone = when (status) {
        WorkStatus.ASSIGNED -> BadgeTone.ACTION
        WorkStatus.ACCEPTED, WorkStatus.IN_PROGRESS, WorkStatus.PARTIAL -> BadgeTone.ACTIVE
        WorkStatus.FINISHED, WorkStatus.COMPLETED -> BadgeTone.DONE
        WorkStatus.DECLINED, WorkStatus.CANCELLED, WorkStatus.NOT_ORDERED -> BadgeTone.MUTED
        WorkStatus.NEW -> BadgeTone.ACTION
        WorkStatus.ON_THE_WAY, WorkStatus.LABEL_BOOKED, WorkStatus.SHIPPED -> BadgeTone.ACTIVE
        WorkStatus.RECEIVED, WorkStatus.DELIVERED -> BadgeTone.DONE
    }
    StatusBadge(status.label, tone)
}

@Composable
fun RunStatusBadge(status: String) {
    val tone = when (status) {
        "sent_to_partner" -> BadgeTone.ACTION
        "completed" -> BadgeTone.DONE
        "cancelled", "awaiting_reassignment" -> BadgeTone.MUTED
        else -> BadgeTone.ACTIVE
    }
    StatusBadge(status.replace('_', ' ').replaceFirstChar { it.uppercase() }, tone)
}

@Composable
fun InventoryOrderStatusBadge(status: InventoryOrderStatus) {
    val tone = when (status) {
        InventoryOrderStatus.PENDING -> BadgeTone.ACTION
        InventoryOrderStatus.PROCESSING, InventoryOrderStatus.PARTIAL,
        InventoryOrderStatus.READY_FOR_DELIVERY, InventoryOrderStatus.SHIPPED -> BadgeTone.ACTIVE
        InventoryOrderStatus.DELIVERED -> BadgeTone.DONE
        InventoryOrderStatus.CANCELLED -> BadgeTone.MUTED
    }
    StatusBadge(status.raw, tone)
}

/** Draft waits on the partner; Pending / Under review are with us. */
@Composable
fun PaymentStatusBadge(status: String) {
    val tone = when (status) {
        "Draft" -> BadgeTone.ACTION
        "Approved", "Paid", "Completed" -> BadgeTone.DONE
        "Rejected", "Failed", "Cancelled" -> BadgeTone.MUTED
        else -> BadgeTone.ACTIVE
    }
    StatusBadge(status.replace('_', ' '), tone)
}

@Composable
fun StatusBadge(label: String, tone: BadgeTone) {
    // Partner web's StatusBadge dot colours: orange = waiting on you,
    // blue = under way, green = done, grey = stopped.
    val color = when (tone) {
        BadgeTone.ACTION -> JytBadgeColor.ORANGE
        BadgeTone.ACTIVE -> JytBadgeColor.BLUE
        BadgeTone.DONE -> JytBadgeColor.GREEN
        BadgeTone.MUTED -> JytBadgeColor.NEUTRAL
    }
    JytStatusBadge(label, color)
}

/** The design's picture — flagged thumbnail resolved server-side, initial
 *  as the fallback (the DesignThumb counterpart). */
@Composable
fun DesignThumb(name: String?, thumbnail: String?, size: Int = 44) {
    val dpSize = size.dp
    Box(
        modifier = Modifier
            .size(dpSize)
            .clip(JytShape.control)
            .background(JytTheme.colors.bgComponent)
            .border(1.dp, JytTheme.colors.borderBase, JytShape.control),
        contentAlignment = Alignment.Center,
    ) {
        val url = thumbnail?.takeIf { it.isNotBlank() }
        if (url != null) {
            AsyncImage(
                model = url,
                contentDescription = name,
                contentScale = ContentScale.Crop,
                modifier = Modifier.size(dpSize),
            )
        } else {
            Text(
                text = (name ?: "D").take(1).uppercase(),
                style = JytText.h2,
                color = JytTheme.colors.fgMuted,
            )
        }
    }
}

/** Caption-over-value stat pair used by the list rows. */
@Composable
fun StatPair(caption: String, value: String, modifier: Modifier = Modifier, alignEnd: Boolean = false) {
    Column(
        modifier = modifier,
        horizontalAlignment = if (alignEnd) Alignment.End else Alignment.Start,
        verticalArrangement = Arrangement.spacedBy(0.dp),
    ) {
        Text(
            text = caption,
            style = JytText.compactXsmall,
            color = JytTheme.colors.fgMuted,
        )
        Text(
            text = value,
            style = JytText.compactSmallPlus,
            color = JytTheme.colors.fgBase,
            // Bounded rows (weights) plus ellipsis — a long amount or date
            // truncates instead of pushing its neighbours off-screen.
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** A row for empty content: icon, headline, supporting copy. */
@Composable
fun EmptyState(icon: androidx.compose.ui.graphics.vector.ImageVector, title: String, subtitle: String) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        androidx.compose.material3.Icon(
            imageVector = icon,
            contentDescription = null,
            tint = JytTheme.colors.fgMuted,
        )
        Text(text = title, style = JytText.h3, color = JytTheme.colors.fgBase)
        Text(
            text = subtitle,
            style = JytText.small,
            color = JytTheme.colors.fgSubtle,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(horizontal = JytSpacing.xl),
        )
    }
}

/** The "Your next step" action as a full-width bottom bar — drag the knob
 *  to the far edge to fire it. The deliberate drag IS the confirmation, so
 *  the action runs directly (no follow-up dialog); releasing early snaps
 *  the knob back. A completed slide buzzes and resets. */
@Composable
fun SlideToConfirmBar(
    text: String,
    enabled: Boolean,
    onSlideComplete: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val density = LocalDensity.current
    val haptics = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()

    val knobSize = 44.dp
    val trackInset = 6.dp
    var trackWidthPx by remember { mutableStateOf(0) }
    val knobPx = with(density) { knobSize.toPx() }
    val insetPx = with(density) { trackInset.toPx() }
    val maxDrag = (trackWidthPx - knobPx - 2 * insetPx).coerceAtLeast(0f)

    val dragX = remember { Animatable(0f) }
    var completing by remember { mutableStateOf(false) }
    val progress = if (maxDrag > 0f) dragX.value / maxDrag else 0f

    Box(
        modifier = modifier
            // Edge-to-edge (targetSdk 36): keep the track above the system
            // navigation bar on pushed screens. Zero where the tab host has
            // already consumed that inset.
            .navigationBarsPadding()
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 10.dp)
            .height(56.dp)
            .clip(JytShape.container)
            .background(
                if (enabled) {
                    JytTheme.colors.buttonInverted.copy(alpha = 0.08f + 0.5f * progress)
                } else {
                    JytTheme.colors.bgDisabled
                }
            )
            .border(1.dp, JytTheme.colors.borderBase, JytShape.container)
            .onGloballyPositioned { trackWidthPx = it.size.width }
            .pointerInput(enabled, maxDrag) {
                detectHorizontalDragGestures(
                    onHorizontalDrag = { change, amount ->
                        if (enabled && !completing) {
                            change.consume()
                            scope.launch {
                                dragX.snapTo((dragX.value + amount).coerceIn(0f, maxDrag))
                            }
                        }
                    },
                    onDragEnd = {
                        if (enabled && !completing && maxDrag > 0f && dragX.value >= maxDrag * 0.92f) {
                            completing = true
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                            onSlideComplete()
                            scope.launch {
                                dragX.animateTo(maxDrag)
                                delay(280)
                                dragX.snapTo(0f)
                                completing = false
                            }
                        } else if (dragX.value > 0f) {
                            scope.launch { dragX.animateTo(0f) }
                        }
                    },
                )
            },
    ) {
        Text(
            text = text,
            style = JytText.compactMediumPlus,
            color = if (enabled) JytTheme.colors.fgBase else JytTheme.colors.fgDisabled,
            modifier = Modifier
                .align(Alignment.Center)
                .padding(horizontal = 24.dp),
        )
        Box(
            modifier = Modifier
                .align(Alignment.CenterStart)
                .padding(start = trackInset)
                .offset { IntOffset(dragX.value.roundToInt(), 0) }
                .size(knobSize)
                .clip(JytShape.control)
                .background(
                    if (enabled) JytTheme.colors.buttonInverted
                    else JytTheme.colors.fgDisabled
                ),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                Icons.AutoMirrored.Filled.ArrowForward,
                contentDescription = null,
                tint = if (enabled) JytTheme.colors.contrastFgPrimary else JytTheme.colors.bgBase,
            )
        }
    }
}
