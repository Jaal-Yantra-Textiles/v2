package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

// #2717 — sign-up and first-run onboarding, the partner-ui register /
// onboarding / create-store flows on the phone.

/** The seller and maker terms a new account accepts. Bump [SELLER_TERMS_VERSION]
 *  with the backend's `SELLER_TERMS_VERSION` and the web portal's. */
const val SELLER_TERMS_URL = "https://www.jaalyantra.com/seller-terms"
const val SELLER_TERMS_VERSION = "2026-12-11"

/** POST /partners — the partner record a new account creates. The backend
 *  derives a unique handle from [name] when none is sent (and rejects a taken
 *  one), and stamps when and from where the [terms] were accepted. */
@Serializable
data class CreatePartnerBody(
    val name: String,
    val handle: String? = null,
    val admin: Admin,
    val terms: Terms? = null,
) {
    @Serializable
    data class Terms(val version: String, val accepted: Boolean = true)

    @Serializable
    data class Admin(
        val email: String,
        @SerialName("first_name") val firstName: String? = null,
        @SerialName("last_name") val lastName: String? = null,
    )
}

/** POST /auth/verification/request — (re)send the email verification code. */
@Serializable
data class VerificationRequestBody(
    @SerialName("entity_id") val entityId: String,
    @SerialName("entity_type") val entityType: String = "email",
    @SerialName("code_provider") val codeProvider: String = "token",
    val metadata: Map<String, String> = mapOf("actor_type" to "partner"),
)

/** GET /partners/details — only what the onboarding gate reads. */
@Serializable
data class PartnerDetailsResponse(val partner: PartnerDetails)

@Serializable
data class PartnerDetails(
    val id: String,
    val name: String? = null,
    @SerialName("is_verified") val isVerified: Boolean = false,
    @SerialName("workspace_type") val workspaceType: String? = null,
    val metadata: JsonObject? = null,
) {
    private fun meta(key: String): JsonElement? = metadata?.get(key)

    val businessName: String?
        get() = (meta("business_name") as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }

    /**
     * The web portal's rule (partner-ui routes/home/home.tsx): onboarding is
     * done when the partner is verified OR finished the essentials step.
     * Older verified partners never got the flag, and must not be sent
     * through onboarding again.
     */
    val onboardingDone: Boolean
        get() = isVerified ||
            (meta("onboarding_essentials_done") as? JsonPrimitive)?.booleanOrNull == true
}

/** PUT /partners/update — the essentials step. `metadata` MERGES on the
 *  server, so only the keys sent here change. */
@Serializable
data class EssentialsBody(
    @SerialName("workspace_type") val workspaceType: String,
    val name: String? = null,
    val metadata: Map<String, JsonElement>,
)

@Serializable
data class PartnerStoresResponse(val stores: List<StoreSummary> = emptyList()) {
    @Serializable
    data class StoreSummary(
        val id: String,
        val name: String? = null,
        @SerialName("supported_currencies") val supportedCurrencies: List<SupportedCurrency> = emptyList(),
    ) {
        /** The store's own currency (#2717 Add product prices in it). */
        val defaultCurrency: String?
            get() = (supportedCurrencies.firstOrNull { it.isDefault } ?: supportedCurrencies.firstOrNull())?.currencyCode
    }

    @Serializable
    data class SupportedCurrency(
        @SerialName("currency_code") val currencyCode: String,
        @SerialName("is_default") val isDefault: Boolean = false,
    )
}

/** POST /partners/stores — store + sales channel + region + warehouse in
 *  one call (createStoreWithDefaultsWorkflow). */
@Serializable
data class CreateStoreBody(
    val store: Store,
    @SerialName("sales_channel") val salesChannel: SalesChannel,
    val region: Region,
    val location: Location,
) {
    @Serializable
    data class Store(
        val name: String,
        @SerialName("supported_currencies") val supportedCurrencies: List<Currency>,
    )

    @Serializable
    data class Currency(
        @SerialName("currency_code") val currencyCode: String,
        @SerialName("is_default") val isDefault: Boolean = true,
    )

    @Serializable
    data class SalesChannel(val name: String, val description: String? = null)

    @Serializable
    data class Region(
        val name: String,
        @SerialName("currency_code") val currencyCode: String,
        val countries: List<String>,
    )

    @Serializable
    data class Location(val name: String, val address: Address)

    @Serializable
    data class Address(
        @SerialName("address_1") val address1: String,
        val city: String? = null,
        @SerialName("postal_code") val postalCode: String? = null,
        /** UPPER case on the stock location (the web sends it so). */
        @SerialName("country_code") val countryCode: String,
    )
}

/** The persona choices — plain words, the stored value behind each. */
enum class WorkspaceChoice(val value: String, val title: String, val blurb: String) {
    SELLER("seller", "I sell my own products", "Your own store and catalogue, orders from your customers."),
    MANUFACTURER("manufacturer", "I make for brands", "Production runs and orders from brands on Luna."),
    INDIVIDUAL("individual", "I'm an artisan", "Tasks and shared folders, nothing more."),
    DESIGNER("designer", "I design", "Designs, briefs and samples."),
}

/** Store currencies offered at sign-up, with the country each defaults to. */
enum class StoreMarket(val currency: String, val country: String, val label: String) {
    INDIA("inr", "in", "India · ₹ INR"),
    EUROPE("eur", "it", "Europe · € EUR"),
    USA("usd", "us", "United States · $ USD"),
    UK("gbp", "gb", "United Kingdom · £ GBP"),
    AUSTRALIA("aud", "au", "Australia · A$ AUD"),
}
