package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * #2942 — what this partner does, read by the server from its records
 * (GET /partners/role-signals). A partner can be several things at once.
 */
@Serializable
data class PartnerRoleSignals(
    val producer: Boolean = false,
    val maker: Boolean = false,
    @SerialName("sells_direct") val sellsDirect: Boolean = false,
    @SerialName("dropship_listed") val dropshipListed: Boolean = false,
    @SerialName("has_design_work") val hasDesignWork: Boolean = false,
)

@Serializable
data class PartnerRoleSignalsResponse(val signals: PartnerRoleSignals)

/** partner-ui's Orders tabs, in its order. */
enum class OrdersTab { ALL, DESIGN, INVENTORY, SHIP_FOR_SELLERS, QUOTES, BUYING_REQUESTS }

enum class CreateOrderChoice { INVENTORY, QUOTE, DRAFT, DESIGN }

/**
 * #2942 — the ONE rule set for the Orders area, a port of partner-ui's
 * `src/lib/partner-role.ts` (keep the two in step). Null signals (still
 * loading, or the call failed) show everything. "Show all" reveals the rest;
 * the thing the partner is on always stays.
 *
 *   Orders tab        shown to
 *   All, Inventory    everyone
 *   Design            producer or maker (or has design work)
 *   Ship for sellers  drop-ship maker
 *   Quotes            maker or own store
 *   Buying requests   producer or maker
 *
 *   Create order →    shown to
 *   Inventory order   producer or own store
 *   Quote             maker or own store
 *   Draft order       own store
 *   New design        whoever sees the Design tab
 */
object PartnerRoleRules {
    /**
     * Has done nothing yet (not producer, maker, own store, or design work): sees
     * everything, since starting a design or buying material is how a partner gets
     * a role. dropship_listed is a default listing flag, not activity.
     */
    fun isNewPartner(s: PartnerRoleSignals): Boolean =
        !s.producer && !s.maker && !s.sellsDirect && !s.hasDesignWork

    fun ordersTabFits(tab: OrdersTab, s: PartnerRoleSignals?): Boolean {
        if (s == null || isNewPartner(s)) return true
        return when (tab) {
            OrdersTab.ALL, OrdersTab.INVENTORY -> true
            OrdersTab.DESIGN -> s.producer || s.maker || s.hasDesignWork
            OrdersTab.SHIP_FOR_SELLERS -> s.dropshipListed
            OrdersTab.QUOTES -> s.maker || s.sellsDirect
            OrdersTab.BUYING_REQUESTS -> s.producer || s.maker
        }
    }

    fun createChoiceFits(choice: CreateOrderChoice, s: PartnerRoleSignals?): Boolean {
        if (s == null || isNewPartner(s)) return true
        return when (choice) {
            CreateOrderChoice.INVENTORY -> s.producer || s.sellsDirect
            CreateOrderChoice.QUOTE -> s.maker || s.sellsDirect
            CreateOrderChoice.DRAFT -> s.sellsDirect
            CreateOrderChoice.DESIGN -> ordersTabFits(OrdersTab.DESIGN, s)
        }
    }

    fun visibleOrdersTabs(
        s: PartnerRoleSignals?,
        showAll: Boolean = false,
        current: OrdersTab? = null,
    ): List<OrdersTab> = OrdersTab.entries.filter { showAll || it == current || ordersTabFits(it, s) }

    fun visibleCreateChoices(s: PartnerRoleSignals?, showAll: Boolean = false): List<CreateOrderChoice> =
        CreateOrderChoice.entries.filter { showAll || createChoiceFits(it, s) }

    /** True when "Show all" would reveal something. */
    fun hasHiddenOrdersTabs(s: PartnerRoleSignals?): Boolean =
        OrdersTab.entries.any { !ordersTabFits(it, s) } ||
            CreateOrderChoice.entries.any { !createChoiceFits(it, s) }

    // ── The app's own Orders list ────────────────────────────────────────
    // The app filters one list by kind instead of partner web's tabs.
    // Design and Inventory are the web tabs of the same name. Sales (store
    // and drop-ship orders) have no web tab of their own; they fit a partner
    // with its own store or one listed to ship for other sellers.

    fun orderKindFits(kind: OrderKind, s: PartnerRoleSignals?): Boolean {
        if (s == null || isNewPartner(s)) return true
        return when (kind) {
            // Founder 2026-12-20: Retail is shown to every partner.
            OrderKind.RETAIL -> true
            OrderKind.DESIGN -> ordersTabFits(OrdersTab.DESIGN, s)
            OrderKind.INVENTORY -> ordersTabFits(OrdersTab.INVENTORY, s)
            OrderKind.SHIP_FOR_SELLERS -> ordersTabFits(OrdersTab.SHIP_FOR_SELLERS, s)
            // Goods JYT sends to the partner's warehouse for production: everyone.
            OrderKind.INCOMING -> true
        }
    }

    fun visibleOrderKinds(
        s: PartnerRoleSignals?,
        showAll: Boolean = false,
        current: OrderKind? = null,
    ): List<OrderKind> = OrderKind.entries.filter { showAll || it == current || orderKindFits(it, s) }

    /** "Show all" is worth offering: a tab, a create choice or a kind is hidden. */
    fun canReveal(s: PartnerRoleSignals?): Boolean =
        hasHiddenOrdersTabs(s) || OrderKind.entries.any { !orderKindFits(it, s) }
}
