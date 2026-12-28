package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * #3041 — "Waiting on you" (GET /partners/asks) and the bell
 * (GET /partners/notifications). Same shapes as partner web.
 */
@Serializable
data class PartnerAsk(
    val id: String,
    val kind: String,
    val title: String,
    val line: String? = null,
    val priority: String = "normal",
    val since: String? = null,
    @SerialName("due_at") val dueAt: String? = null,
    @SerialName("age_days") val ageDays: Int? = null,
    @SerialName("resource_type") val resourceType: String? = null,
    @SerialName("resource_id") val resourceId: String? = null,
    @SerialName("web_path") val webPath: String = "/",
    val app: AskApp = AskApp(),
)

@Serializable
data class AskApp(val screen: String = "web", val id: String? = null)

@Serializable
data class PartnerAsksResponse(
    val asks: List<PartnerAsk> = emptyList(),
    val count: Int = 0,
    /** Kinds the server could not read this time: the list may be short. */
    val partial: List<String> = emptyList(),
)

@Serializable
data class PartnerNotification(
    val id: String,
    @SerialName("trigger_type") val triggerType: String? = null,
    @SerialName("resource_type") val resourceType: String? = null,
    @SerialName("resource_id") val resourceId: String? = null,
    val data: JsonObject? = null,
    @SerialName("created_at") val createdAt: String? = null,
    @SerialName("is_unread") val isUnread: Boolean = false,
) {
    private fun str(key: String): String? =
        (data?.get(key) as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotBlank() }

    val title: String get() = str("title") ?: "Update"
    val description: String? get() = str("description")
    /** Every data key as a string, for routing ([AskRouting.forKeys]). */
    fun key(name: String): String? = when (name) {
        "resource_type" -> resourceType ?: str(name)
        "resource_id" -> resourceId ?: str(name)
        else -> str(name)
    }
}

@Serializable
data class PartnerNotificationListResponse(
    val notifications: List<PartnerNotification> = emptyList(),
    val count: Int = 0,
)

@Serializable
data class PartnerNotificationsUnread(@SerialName("unread_count") val unreadCount: Int = 0)

/** Where a tapped ask, bell row or push goes. */
sealed interface AppTarget {
    data class Run(val id: String) : AppTarget
    data class Task(val id: String) : AppTarget
    data class Enquiry(val id: String) : AppTarget
    data class IncomingDelivery(val id: String) : AppTarget
    data class InventoryOrder(val id: String) : AppTarget
    /** The app has no screen for it: open this partner-web path in the browser. */
    data class Web(val path: String) : AppTarget
}

object AskRouting {
    const val PARTNER_WEB = "https://partner.jaalyantra.com"
    /** Home shows at most this many; the rest sit behind "See all". */
    const val HOME_SHOWN = 5

    /** The screen an ask opens: straight onto the thing to do. */
    fun forAsk(ask: PartnerAsk): AppTarget {
        val id = ask.app.id?.takeIf { it.isNotBlank() }
        return when {
            id == null -> AppTarget.Web(ask.webPath)
            ask.app.screen == "run" -> AppTarget.Run(id)
            ask.app.screen == "task" -> AppTarget.Task(id)
            ask.app.screen == "enquiry" -> AppTarget.Enquiry(id)
            ask.app.screen == "incoming_delivery" -> AppTarget.IncomingDelivery(id)
            // inquiry, incoming_material, web, and any screen this build does not know.
            else -> AppTarget.Web(ask.webPath)
        }
    }

    /**
     * The screen a bell row or a push opens, from the keys the backend stamps
     * (named ids first, then resource_type + resource_id, then its web url).
     * null = nothing to open.
     */
    fun forKeys(get: (String) -> String?): AppTarget? {
        fun k(name: String) = get(name)?.takeIf { it.isNotBlank() }
        k("incoming_delivery_id")?.let { return AppTarget.IncomingDelivery(it) }
        k("inventory_order_id")?.let { return AppTarget.InventoryOrder(it) }
        k("production_run_id")?.let { return AppTarget.Run(it) }
        val rid = k("resource_id")
        if (rid != null) {
            when (k("resource_type")) {
                "task" -> return AppTarget.Task(rid)
                "quote_enquiry", "partner_quote_enquiry" -> return AppTarget.Enquiry(rid)
                "design_inquiry" -> return AppTarget.Web(k("url")?.takeIf { it.startsWith("/") } ?: "/inquiries/$rid")
            }
        }
        val url = k("url") ?: return null
        return if (url.startsWith("/")) AppTarget.Web(url) else null
    }

    fun webUrl(path: String): String = PARTNER_WEB + (if (path.startsWith("/")) path else "/$path")

    /** The short time note on a row: Overdue / Due 3 Jan / Today / 4 days. */
    fun whenLabel(ask: PartnerAsk, now: Instant = Instant.now(), zone: ZoneId = ZoneId.systemDefault()): String? {
        val due = ask.dueAt?.let { runCatching { Instant.parse(it) }.getOrNull() }
        if (due != null) {
            if (due.isBefore(now)) return "Overdue"
            return "Due " + DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH).withZone(zone).format(due)
        }
        return when (val d = ask.ageDays) {
            null -> null
            0 -> "Today"
            1 -> "1 day"
            else -> "$d days"
        }
    }

    /** "3 things need you" — the line under the heading. */
    fun countLine(n: Int): String? = when {
        n <= 0 -> null
        n == 1 -> "1 thing needs you"
        else -> "$n things need you"
    }
}
