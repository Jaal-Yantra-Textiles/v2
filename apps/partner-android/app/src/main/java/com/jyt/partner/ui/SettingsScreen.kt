package com.jyt.partner.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Inbox
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.rememberVectorPainter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jyt.partner.ui.theme.JytShape
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import com.jyt.partner.AuthViewModel

/** Settings — the Profile tab's account block plus the app's secondary
 *  surfaces. Incoming deliveries (#2286) lives here: goods delivered TO the
 *  partner's warehouse, whoever supplies them. */
@Composable
fun SettingsScreen(
    auth: AuthViewModel,
    onOpenIncoming: () -> Unit,
    onOpenPayments: () -> Unit,
    onOpenPlan: () -> Unit = {},
    onOpenTwoStep: () -> Unit = {},
) {
    val state by auth.state.collectAsState()
    val me = (state as? AuthViewModel.State.SignedIn)?.me
    val context = LocalContext.current

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(bottom = 24.dp),
        // SectionCard carries no outer margin, so stacked cards touched.
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        JytPageHeading("Settings")

        // ── Money
        SectionCard("Money") {
            SettingsLink(
                icon = Icons.Filled.Payments,
                title = "Payments",
                subtitle = "Request payment for completed work, and see what's been paid",
                onClick = onOpenPayments,
            )
            SettingsLink(
                icon = Icons.Filled.ReceiptLong,
                title = "Plan & billing",
                subtitle = "Your plan, offers and monthly bills",
                onClick = onOpenPlan,
            )
        }

        // ── Deliveries
        SectionCard("Deliveries") {
            SettingsLink(
                icon = Icons.Filled.Inbox,
                title = "Incoming deliveries",
                subtitle = "Goods sent to your warehouse — confirm what arrived",
                onClick = onOpenIncoming,
            )
        }

        // ── Security
        SectionCard("Security") {
            SettingsLink(
                icon = Icons.Filled.Lock,
                title = "Two-step sign-in",
                subtitle = "Ask for a code from your authenticator app when you sign in",
                onClick = onOpenTwoStep,
            )
        }

        // ── Account (the old Profile screen's content)
        me?.let { partner ->
            SectionCard("Account") {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    // Medusa Avatar: rounded square, neutral fill, initial.
                    Surface(
                        shape = JytShape.control,
                        color = JytTheme.colors.bgComponentHover,
                        border = androidx.compose.foundation.BorderStroke(1.dp, JytTheme.colors.borderBase),
                        modifier = Modifier.size(44.dp),
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(
                                text = partner.displayName.take(1).uppercase(),
                                style = JytText.h2,
                                color = JytTheme.colors.fgSubtle,
                            )
                        }
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(partner.displayName, style = JytText.compactMediumPlus)
                        partner.admin?.email?.let {
                            Text(it, style = JytText.compactSmall, color = JytTheme.colors.fgSubtle)
                        }
                        partner.admin?.role?.let {
                            Text("Role: $it", style = JytText.compactSmall, color = JytTheme.colors.fgSubtle)
                        }
                    }
                }
            }
        }

        // ── Sign out
        JytDangerButton(
            onClick = { auth.logout(context) },
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 16.dp),
        ) {
            Icon(painter = rememberVectorPainter(Icons.AutoMirrored.Filled.Logout), contentDescription = null)
            Text(text = "Sign out", modifier = Modifier.padding(start = 8.dp))
        }
    }
}

@Composable
private fun SettingsLink(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    title: String,
    subtitle: String,
    onClick: () -> Unit,
) {
    ClickableRow(onClick = onClick) {
        // Medusa IconBadge: a small bordered tile holding the icon.
        Surface(
            shape = JytShape.control,
            color = JytTheme.colors.bgComponent,
            border = androidx.compose.foundation.BorderStroke(1.dp, JytTheme.colors.borderBase),
            modifier = Modifier.size(36.dp),
        ) {
            Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    icon,
                    contentDescription = null,
                    tint = JytTheme.colors.fgSubtle,
                    modifier = Modifier.size(18.dp),
                )
            }
        }
        Spacer(Modifier.size(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = JytText.compactMediumPlus)
            Text(
                subtitle,
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
            )
        }
        Icon(
            Icons.AutoMirrored.Filled.KeyboardArrowRight,
            contentDescription = null,
            tint = JytTheme.colors.fgMuted,
        )
    }
}
