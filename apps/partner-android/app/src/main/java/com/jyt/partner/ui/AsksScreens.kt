package com.jyt.partner.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.AppTarget
import com.jyt.partner.models.AskRouting
import com.jyt.partner.models.PartnerAsk
import com.jyt.partner.models.PartnerAsksResponse
import com.jyt.partner.models.PartnerNotification
import com.jyt.partner.ui.theme.JytSpacing
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * #3041 — "Waiting on you" on Home: the few things this partner has to do.
 * At most five rows; a tap opens the thing itself. Plain words, no badges.
 * Quiet while loading or on error: Home must never fail over this card.
 */
@Composable
fun AsksHomeCard(refreshKey: Int, onOpen: (AppTarget) -> Unit, onSeeAll: () -> Unit) {
    val context = LocalContext.current
    var result by remember { mutableStateOf<PartnerAsksResponse?>(null) }
    LaunchedEffect(refreshKey) {
        result = try {
            PartnerApi.get(context).asks()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            result // keep what the last good load knew
        }
    }
    val r = result ?: return
    JytCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(start = JytSpacing.lg, end = JytSpacing.sm, top = JytSpacing.md, bottom = JytSpacing.sm)) {
            JytSectionHeading(
                "Waiting on you",
                action = if (r.asks.size > AskRouting.HOME_SHOWN) {
                    { JytTextButton(onClick = onSeeAll) { Text("See all") } }
                } else null,
            )
            AskRouting.countLine(r.asks.size)?.let {
                Text(it, style = JytText.small, color = JytTheme.colors.fgSubtle)
            }
        }
        if (r.asks.isEmpty()) {
            JytDivider()
            Text(
                "Nothing is waiting on you. New jobs, payments and deliveries will show up here.",
                style = JytText.small,
                color = JytTheme.colors.fgSubtle,
                modifier = Modifier.padding(horizontal = JytSpacing.lg, vertical = JytSpacing.md),
            )
        } else {
            r.asks.take(AskRouting.HOME_SHOWN).forEach { ask ->
                JytDivider()
                AskRow(ask) { onOpen(AskRouting.forAsk(ask)) }
            }
        }
        if (r.partial.isNotEmpty()) {
            JytDivider()
            Text(
                "Some items could not be loaded just now. Pull down to try again.",
                style = JytText.xsmall,
                color = JytTheme.colors.fgMuted,
                modifier = Modifier.padding(horizontal = JytSpacing.lg, vertical = JytSpacing.sm),
            )
        }
    }
}

@Composable
private fun AskRow(ask: PartnerAsk, onClick: () -> Unit) {
    JytListRow(
        title = ask.title,
        subtitle = ask.line,
        trailing = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                AskRouting.whenLabel(ask)?.let {
                    Text(it, style = JytText.compactSmall, color = JytTheme.colors.fgMuted)
                }
                Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = JytTheme.colors.fgMuted)
            }
        },
        onClick = onClick,
    )
}

/** Every ask, for "See all". */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AsksScreen(onBack: () -> Unit, onOpen: (AppTarget) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var result by remember { mutableStateOf<PartnerAsksResponse?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    suspend fun load() {
        try {
            result = PartnerApi.get(context).asks(); error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (result == null) error = e.message ?: "Couldn't load what is waiting on you."
        }
    }
    LaunchedEffect(Unit) { load() }
    BackScaffold("Waiting on you", onBack) {
        val r = result
        when {
            r == null && error != null -> ErrorState("Couldn't load", error.orEmpty()) { scope.launch { load() } }
            r == null -> ListSkeleton(rows = 5, thumb = false)
            else -> PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = { scope.launch { refreshing = true; load(); refreshing = false } },
                modifier = Modifier.fillMaxSize(),
            ) {
                if (r.asks.isEmpty()) {
                    EmptyState(Icons.Outlined.Notifications, "Nothing is waiting on you", "New jobs, payments and deliveries will show up here.")
                } else {
                    LazyColumn(Modifier.fillMaxSize()) {
                        itemsIndexed(r.asks, key = { _, a -> a.id }) { i, ask ->
                            if (i > 0) JytDivider()
                            AskRow(ask) { onOpen(AskRouting.forAsk(ask)) }
                        }
                    }
                }
            }
        }
    }
}

/** The bell on Home, with a dot while anything is unread. */
@Composable
fun NotificationsBell(refreshKey: Int, onClick: () -> Unit) {
    val context = LocalContext.current
    var unread by remember { mutableIntStateOf(0) }
    LaunchedEffect(refreshKey) {
        unread = try {
            PartnerApi.get(context).unreadNotifications().unreadCount
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            unread
        }
    }
    IconButton(onClick = onClick) {
        Box {
            Icon(
                if (unread > 0) Icons.Filled.Notifications else Icons.Outlined.Notifications,
                contentDescription = if (unread > 0) "Notifications, $unread new" else "Notifications",
                tint = JytTheme.colors.fgBase,
            )
            if (unread > 0) {
                Box(
                    Modifier
                        .align(Alignment.TopEnd)
                        .size(8.dp)
                        .background(JytTheme.colors.fgError, CircleShape),
                )
            }
        }
    }
}

/**
 * The bell: what JYT and the platform told this partner. Opening it marks
 * everything read (one last-seen time per partner, like partner web); the
 * rows that were new stay bold for this visit.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(onBack: () -> Unit, onOpen: (AppTarget) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var rows by remember { mutableStateOf<List<PartnerNotification>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    suspend fun load() {
        try {
            val api = PartnerApi.get(context)
            rows = api.notifications().notifications
            error = null
            try {
                api.markNotificationsRead()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Still unread next time; nothing else depends on it.
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (rows == null) error = e.message ?: "Couldn't load your notifications."
        }
    }
    LaunchedEffect(Unit) { load() }
    BackScaffold("Notifications", onBack) {
        val list = rows
        when {
            list == null && error != null -> ErrorState("Couldn't load", error.orEmpty()) { scope.launch { load() } }
            list == null -> ListSkeleton(rows = 6, thumb = false)
            else -> PullToRefreshBox(
                isRefreshing = refreshing,
                onRefresh = { scope.launch { refreshing = true; load(); refreshing = false } },
                modifier = Modifier.fillMaxSize(),
            ) {
                if (list.isEmpty()) {
                    EmptyState(Icons.Outlined.Notifications, "No notifications yet", "New jobs, payments and messages from JYT show up here.")
                } else {
                    LazyColumn(Modifier.fillMaxSize()) {
                        itemsIndexed(list, key = { _, n -> n.id }) { i, n ->
                            if (i > 0) JytDivider()
                            val target = AskRouting.forKeys(n::key)
                            NotificationRow(n, onClick = target?.let { t -> { onOpen(t) } })
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun NotificationRow(n: PartnerNotification, onClick: (() -> Unit)?) {
    JytListRow(
        title = n.title,
        subtitle = n.description,
        leading = {
            Box(
                Modifier
                    .size(8.dp)
                    .background(if (n.isUnread) JytTheme.colors.fgInteractive else androidx.compose.ui.graphics.Color.Transparent, CircleShape),
            )
        },
        trailing = n.createdAt?.let { at ->
            { Text(shortAgo(at), style = JytText.compactSmall, color = JytTheme.colors.fgMuted) }
        },
        onClick = onClick,
    )
}

/** "now", "3h", "2d", or the date. */
internal fun shortAgo(iso: String, now: java.time.Instant = java.time.Instant.now()): String {
    val t = runCatching { java.time.Instant.parse(iso) }.getOrNull() ?: return ""
    val mins = java.time.Duration.between(t, now).toMinutes()
    return when {
        mins < 1 -> "now"
        mins < 60 -> "${mins}m"
        mins < 60 * 24 -> "${mins / 60}h"
        mins < 60 * 24 * 7 -> "${mins / (60 * 24)}d"
        else -> java.time.format.DateTimeFormatter.ofPattern("d MMM", java.util.Locale.ENGLISH)
            .withZone(java.time.ZoneId.systemDefault()).format(t)
    }
}

@Composable
private fun BackScaffold(title: String, onBack: () -> Unit, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxSize().navigationBarsPadding()) {
        JytTopBar(
            title = { Text(title) },
            navigationIcon = {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                }
            },
        )
        content()
    }
}
