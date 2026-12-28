package com.jyt.partner.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextFieldColors
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.jyt.partner.ui.theme.JytShape
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import com.jyt.partner.ui.theme.TagColors

// Medusa UI's building blocks (@medusajs/ui 4.1.9 — the version partner web
// ships) rebuilt on Material 3: Container, Button (primary / secondary /
// transparent / danger), Input, Badge, Heading. Screens use these instead
// of stock M3 so they read like partner web: white containers with a thin
// border on a very light grey page, 6dp controls, Inter at 13–14sp.

// ── Container ────────────────────────────────────────────────────────────

/** Medusa `Container`: bg-base, rounded-lg, the card-rest hairline + soft
 *  shadow. Clickable when [onClick] is set. */
@Composable
fun JytCard(
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
    containerColor: Color = JytTheme.colors.bgBase,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = JytTheme.colors
    val shape = JytShape.container
    val cardModifier = modifier.then(
        if (colors.isDark) Modifier
        // #3041 slice 4: a soft, warm shadow lifts the white card off the
        // cream page; the hairline stays faint.
        else Modifier.shadow(
            elevation = 3.dp,
            shape = shape,
            ambientColor = Color(0xFF3B2F1E).copy(alpha = 0.05f),
            spotColor = Color(0xFF3B2F1E).copy(alpha = 0.10f),
        )
    )
    val border = BorderStroke(1.dp, colors.borderBase)
    if (onClick != null) {
        Surface(
            onClick = onClick,
            modifier = cardModifier,
            shape = shape,
            color = containerColor,
            contentColor = colors.fgBase,
            border = border,
        ) { Column(content = content) }
    } else {
        Surface(
            modifier = cardModifier,
            shape = shape,
            color = containerColor,
            contentColor = colors.fgBase,
            border = border,
        ) { Column(content = content) }
    }
}

// ── Headings ─────────────────────────────────────────────────────────────

/** Medusa `Heading level="h2"` inside a container header, with an optional
 *  control on the right. */
@Composable
fun JytSectionHeading(
    text: String,
    modifier: Modifier = Modifier,
    action: (@Composable () -> Unit)? = null,
) {
    Row(modifier = modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(
            text = text,
            style = JytText.h2,
            color = JytTheme.colors.fgBase,
            modifier = Modifier.weight(1f),
        )
        action?.invoke()
    }
}

/** A small subtle label over a group of list cards (txt-compact-small-plus,
 *  fg-subtle) — the "Ongoing · 3" style group header. */
@Composable
fun JytGroupLabel(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = JytText.compactSmallPlus,
        color = JytTheme.colors.fgSubtle,
        modifier = modifier.padding(
            start = JytSpacing.gutter,
            end = JytSpacing.gutter,
            top = JytSpacing.lg,
            bottom = JytSpacing.sm,
        ),
    )
}

/** The hairline Medusa draws between rows of a container (divide-y). */
@Composable
fun JytDivider(modifier: Modifier = Modifier) {
    HorizontalDivider(modifier = modifier, thickness = 1.dp, color = JytTheme.colors.borderBase)
}

// ── List row ─────────────────────────────────────────────────────────────

/** A row inside a container: optional leading slot, title + subtitle,
 *  optional trailing slot. Tappable when [onClick] is set. */
@Composable
fun JytListRow(
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    leading: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
    onClick: (() -> Unit)? = null,
) {
    val body: @Composable () -> Unit = {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = JytSpacing.lg, vertical = JytSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(JytSpacing.md),
        ) {
            leading?.invoke()
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(title, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
                if (subtitle != null) {
                    Text(
                        subtitle,
                        style = JytText.compactSmall,
                        color = JytTheme.colors.fgSubtle,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            trailing?.invoke()
        }
    }
    if (onClick != null) {
        Surface(onClick = onClick, color = Color.Transparent, modifier = modifier.fillMaxWidth()) { body() }
    } else {
        Box(modifier.fillMaxWidth()) { body() }
    }
}

// ── Buttons ──────────────────────────────────────────────────────────────

object JytButtonDefaults {
    /** Medusa base button: px-4 py-2.5, 40px tall. */
    val ContentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)
    val MinHeight = 40.dp
}

private enum class JytButtonVariant { PRIMARY, SECONDARY, TRANSPARENT, DANGER }

@Composable
private fun JytButtonImpl(
    variant: JytButtonVariant,
    onClick: () -> Unit,
    modifier: Modifier,
    enabled: Boolean,
    contentPadding: PaddingValues,
    content: @Composable RowScope.() -> Unit,
) {
    val c = JytTheme.colors
    val (bg, fg) = when (variant) {
        JytButtonVariant.PRIMARY -> c.buttonInverted to c.contrastFgPrimary
        JytButtonVariant.SECONDARY -> c.buttonNeutral to c.fgBase
        JytButtonVariant.TRANSPARENT -> Color.Transparent to c.fgBase
        JytButtonVariant.DANGER -> c.buttonDanger to c.fgOnColor
    }
    val border = when (variant) {
        JytButtonVariant.SECONDARY -> BorderStroke(1.dp, c.borderStrong)
        else -> null
    }
    // No drop shadow: on Android it would paint the whole 48dp touch
    // target, not the 40dp button. The hairline carries the edge instead.
    Button(
        onClick = onClick,
        modifier = modifier.defaultMinSize(minHeight = JytButtonDefaults.MinHeight),
        enabled = enabled,
        shape = JytShape.control,
        colors = ButtonDefaults.buttonColors(
            containerColor = bg,
            contentColor = fg,
            disabledContainerColor = if (variant == JytButtonVariant.TRANSPARENT) Color.Transparent else c.bgDisabled,
            disabledContentColor = c.fgDisabled,
        ),
        elevation = null,
        border = if (!enabled && variant != JytButtonVariant.TRANSPARENT) BorderStroke(1.dp, c.borderBase) else border,
        contentPadding = contentPadding,
    ) {
        CompositionLocalProvider(LocalTextStyle provides JytText.compactMediumPlus) {
            content()
        }
    }
}

/** Medusa `Button variant="primary"` — the dark inverted button. */
@Composable
fun JytPrimaryButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    contentPadding: PaddingValues = JytButtonDefaults.ContentPadding,
    content: @Composable RowScope.() -> Unit,
) = JytButtonImpl(JytButtonVariant.PRIMARY, onClick, modifier, enabled, contentPadding, content)

/** Medusa `Button variant="secondary"` — white with a hairline border. */
@Composable
fun JytSecondaryButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    contentPadding: PaddingValues = JytButtonDefaults.ContentPadding,
    content: @Composable RowScope.() -> Unit,
) = JytButtonImpl(JytButtonVariant.SECONDARY, onClick, modifier, enabled, contentPadding, content)

/** Medusa `Button variant="transparent"` — text-only. */
@Composable
fun JytTextButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    contentPadding: PaddingValues = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
    content: @Composable RowScope.() -> Unit,
) = JytButtonImpl(JytButtonVariant.TRANSPARENT, onClick, modifier, enabled, contentPadding, content)

/** Medusa `Button variant="danger"` — rose. */
@Composable
fun JytDangerButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    contentPadding: PaddingValues = JytButtonDefaults.ContentPadding,
    content: @Composable RowScope.() -> Unit,
) = JytButtonImpl(JytButtonVariant.DANGER, onClick, modifier, enabled, contentPadding, content)

// ── Input ────────────────────────────────────────────────────────────────

/** Medusa `Input` colours: bg-field fill, border-base hairline, blue focus
 *  ring (border-interactive), rose when invalid. */
@Composable
fun jytTextFieldColors(): TextFieldColors {
    val c = JytTheme.colors
    return OutlinedTextFieldDefaults.colors(
        focusedTextColor = c.fgBase,
        unfocusedTextColor = c.fgBase,
        disabledTextColor = c.fgDisabled,
        focusedContainerColor = c.bgFieldComponent,
        unfocusedContainerColor = c.bgField,
        disabledContainerColor = c.bgDisabled,
        errorContainerColor = c.bgField,
        cursorColor = c.fgBase,
        focusedBorderColor = c.borderInteractive,
        unfocusedBorderColor = c.borderStrong,
        disabledBorderColor = c.borderBase,
        errorBorderColor = c.borderError,
        focusedLeadingIconColor = c.fgMuted,
        unfocusedLeadingIconColor = c.fgMuted,
        focusedTrailingIconColor = c.fgMuted,
        unfocusedTrailingIconColor = c.fgMuted,
        focusedLabelColor = c.fgSubtle,
        unfocusedLabelColor = c.fgSubtle,
        focusedPlaceholderColor = c.fgMuted,
        unfocusedPlaceholderColor = c.fgMuted,
        focusedSupportingTextColor = c.fgMuted,
        unfocusedSupportingTextColor = c.fgMuted,
        errorSupportingTextColor = c.fgError,
        errorLabelColor = c.fgError,
        focusedPrefixColor = c.fgMuted,
        unfocusedPrefixColor = c.fgMuted,
    )
}

/** Medusa `Label` + `Input`: the label sits ABOVE a compact 44dp field
 *  (txt-compact-small-plus), the way partner web's forms lay out — not
 *  Material's floating label. Same parameters as OutlinedTextField. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JytTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    readOnly: Boolean = false,
    textStyle: TextStyle = LocalTextStyle.current,
    label: (@Composable () -> Unit)? = null,
    placeholder: (@Composable () -> Unit)? = null,
    leadingIcon: (@Composable () -> Unit)? = null,
    trailingIcon: (@Composable () -> Unit)? = null,
    prefix: (@Composable () -> Unit)? = null,
    suffix: (@Composable () -> Unit)? = null,
    supportingText: (@Composable () -> Unit)? = null,
    isError: Boolean = false,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    singleLine: Boolean = false,
    maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE,
    minLines: Int = 1,
) {
    val c = JytTheme.colors
    val colors = jytTextFieldColors()
    val interaction = remember { MutableInteractionSource() }
    val mergedStyle = JytText.compactMedium.merge(textStyle).copy(
        color = if (enabled) c.fgBase else c.fgDisabled,
    )
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        if (label != null) {
            CompositionLocalProvider(LocalTextStyle provides JytText.compactSmallPlus.copy(color = c.fgBase)) {
                label()
            }
        }
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = 44.dp),
            enabled = enabled,
            readOnly = readOnly,
            textStyle = mergedStyle,
            cursorBrush = SolidColor(c.fgBase),
            visualTransformation = visualTransformation,
            keyboardOptions = keyboardOptions,
            keyboardActions = keyboardActions,
            interactionSource = interaction,
            singleLine = singleLine,
            maxLines = maxLines,
            minLines = minLines,
            decorationBox = { inner ->
                OutlinedTextFieldDefaults.DecorationBox(
                    value = value,
                    innerTextField = inner,
                    enabled = enabled,
                    singleLine = singleLine,
                    visualTransformation = visualTransformation,
                    interactionSource = interaction,
                    isError = isError,
                    placeholder = placeholder?.let { p ->
                        { CompositionLocalProvider(LocalTextStyle provides JytText.compactMedium) { p() } }
                    },
                    leadingIcon = leadingIcon,
                    trailingIcon = trailingIcon,
                    prefix = prefix,
                    suffix = suffix,
                    supportingText = supportingText,
                    colors = colors,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 11.dp),
                    container = {
                        OutlinedTextFieldDefaults.Container(
                            enabled = enabled,
                            isError = isError,
                            interactionSource = interaction,
                            colors = colors,
                            shape = JytShape.control,
                            focusedBorderThickness = 1.5.dp,
                            unfocusedBorderThickness = 1.dp,
                        )
                    },
                )
            },
        )
    }
}

// ── Badges ───────────────────────────────────────────────────────────────

enum class JytBadgeColor { NEUTRAL, BLUE, GREEN, ORANGE, RED, PURPLE }

@Composable
private fun tagColors(color: JytBadgeColor): TagColors {
    val c = JytTheme.colors
    return when (color) {
        JytBadgeColor.NEUTRAL -> c.tagNeutral
        JytBadgeColor.BLUE -> c.tagBlue
        JytBadgeColor.GREEN -> c.tagGreen
        JytBadgeColor.ORANGE -> c.tagOrange
        JytBadgeColor.RED -> c.tagRed
        JytBadgeColor.PURPLE -> c.tagPurple
    }
}

/** Medusa `Badge size="2xsmall"`: tag fill + border, rounded-md, 12sp 500. */
@Composable
fun JytBadge(label: String, color: JytBadgeColor = JytBadgeColor.NEUTRAL, modifier: Modifier = Modifier) {
    val t = tagColors(color)
    Text(
        text = label,
        style = JytText.compactXsmallPlus,
        color = t.text,
        maxLines = 1,
        modifier = modifier
            .background(t.bg, JytShape.control)
            .border(1.dp, t.border, JytShape.control)
            .padding(horizontal = 6.dp, vertical = 1.dp),
    )
}

/** Medusa `StatusBadge`: bg-subtle chip with a hairline border and a small
 *  coloured square dot — the status pill in partner web's tables. */
@Composable
fun JytStatusBadge(label: String, color: JytBadgeColor, modifier: Modifier = Modifier) {
    val c = JytTheme.colors
    val t = tagColors(color)
    Row(
        modifier = modifier
            .background(c.bgSubtle, JytShape.control)
            .border(1.dp, c.borderBase, JytShape.control)
            .padding(start = 6.dp, end = 6.dp, top = 1.dp, bottom = 1.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).background(t.icon, JytShape.sm))
        Spacer(Modifier.width(6.dp))
        Text(
            text = label,
            style = JytText.compactXsmallPlus,
            color = c.fgSubtle,
            maxLines = 1,
        )
    }
}

// ── Top bar ──────────────────────────────────────────────────────────────

/** A white top bar with partner web's bottom hairline; title in h1-core. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JytTopBar(
    title: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    navigationIcon: @Composable () -> Unit = {},
    actions: @Composable RowScope.() -> Unit = {},
) {
    val c = JytTheme.colors
    Column(modifier) {
        TopAppBar(
            title = { CompositionLocalProvider(LocalTextStyle provides JytText.h1) { title() } },
            navigationIcon = navigationIcon,
            actions = actions,
            colors = TopAppBarDefaults.topAppBarColors(
                containerColor = c.bgBase,
                scrolledContainerColor = c.bgBase,
                titleContentColor = c.fgBase,
                navigationIconContentColor = c.fgSubtle,
                actionIconContentColor = c.fgSubtle,
            ),
        )
        JytDivider()
    }
}

// ── Page heading ─────────────────────────────────────────────────────────

/** The title at the top of a tab (partner web's page `Heading`, h1-core
 *  18sp/500), with an optional control or count on the right. */
@Composable
fun JytPageHeading(
    text: String,
    modifier: Modifier = Modifier,
    trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 52.dp)
            .padding(start = JytSpacing.gutter, end = JytSpacing.gutter, top = JytSpacing.sm, bottom = JytSpacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(text, style = JytText.h1, color = JytTheme.colors.fgBase, modifier = Modifier.weight(1f))
        trailing?.invoke(this)
    }
}
