package com.jyt.partner.api

import android.content.Context
import android.util.Log
import com.jyt.partner.BuildConfig
import com.jyt.partner.TokenStore
import com.jyt.partner.models.currencyCode
import com.jyt.partner.models.AddDesignMaterialResponse
import com.jyt.partner.models.CreateProductResponse
import com.jyt.partner.models.DropshipEnableResponse
import com.jyt.partner.models.DropshipMakersResponse
import com.jyt.partner.models.DropshipRead
import com.jyt.partner.models.DropshipStateResponse
import com.jyt.partner.models.AdvancedProductBody
import com.jyt.partner.models.InventoryLevelsResponse
import com.jyt.partner.models.OptionPalettesResponse
import com.jyt.partner.models.PartnerInventoryItemsResponse
import com.jyt.partner.models.ProductCategoriesResponse
import com.jyt.partner.models.ProductCollectionsResponse
import com.jyt.partner.models.ProductDetail
import com.jyt.partner.models.ProductDetailResponse
import com.jyt.partner.models.ProductTagsResponse
import com.jyt.partner.models.ProductTypesResponse
import com.jyt.partner.models.ProductUpdateBody
import com.jyt.partner.models.ProductVariantDetail
import com.jyt.partner.models.ShippingProfilesPreviewResponse
import com.jyt.partner.models.VariantDetailResponse
import com.jyt.partner.models.VariantUpdateBody
import com.jyt.partner.models.createLevelBody
import com.jyt.partner.models.OptionsProductBody
import com.jyt.partner.models.QuickProductBody
import com.jyt.partner.models.StoreProduct
import com.jyt.partner.models.StoreProductListResponse
import com.jyt.partner.models.AddMaterialBody
import com.jyt.partner.models.AddRunMaterialResponse
import com.jyt.partner.models.AttachMediaBody
import com.jyt.partner.models.CatalogMaterialListResponse
import com.jyt.partner.models.BookPickupBody
import com.jyt.partner.models.BookPickupResponse
import com.jyt.partner.models.PickupBooking
import com.jyt.partner.models.ShipmentLabel
import com.jyt.partner.models.CreatePaymentSubmissionBody
import com.jyt.partner.models.PartnerPaymentsResponse
import com.jyt.partner.models.pending
import com.jyt.partner.models.PayableRunsResponse
import com.jyt.partner.models.PaymentSubmission
import com.jyt.partner.models.PaymentSubmissionListResponse
import com.jyt.partner.models.PaymentSubmissionResponse
import com.jyt.partner.models.SubmitPaymentBody
import com.jyt.partner.models.AttachMediaFile
import com.jyt.partner.models.CompleteInventoryOrderBody
import com.jyt.partner.models.CreateShipmentBody
import com.jyt.partner.models.CreateShipmentResponse
import com.jyt.partner.models.CreatedShipment
import com.jyt.partner.models.ShipmentCarriersResponse
import com.jyt.partner.models.DesignDetail
import com.jyt.partner.models.DesignDetailResponse
import com.jyt.partner.models.IncomingDeliveriesResponse
import com.jyt.partner.models.InventoryOrderChargesResponse
import com.jyt.partner.models.MoodboardBoardsResponse
import com.jyt.partner.models.PartnerDesignListResponse
import com.jyt.partner.models.PartnerException
import com.jyt.partner.models.PartnerInventoryOrder
import com.jyt.partner.models.PartnerInventoryOrderDetailResponse
import com.jyt.partner.models.PartnerInventoryOrderListResponse
import com.jyt.partner.models.PartnerMe
import com.jyt.partner.models.PartnerRoleSignals
import com.jyt.partner.models.PartnerRoleSignalsResponse
import com.jyt.partner.models.CreatePartnerBody
import com.jyt.partner.models.CreateStoreBody
import com.jyt.partner.models.EssentialsBody
import com.jyt.partner.models.PartnerDetails
import com.jyt.partner.models.PartnerDetailsResponse
import com.jyt.partner.models.PartnerStoresResponse
import com.jyt.partner.models.VerificationRequestBody
import com.jyt.partner.models.WorkspaceChoice
import com.jyt.partner.models.PartnerOrder
import com.jyt.partner.models.PartnerOrderDetailResponse
import com.jyt.partner.models.PartnerOrderListResponse
import com.jyt.partner.models.decodeOrderList
import com.jyt.partner.models.PartnerTask
import com.jyt.partner.models.PartnerTaskActionResponse
import com.jyt.partner.models.PartnerTaskDetailResponse
import com.jyt.partner.models.PartnerTaskListResponse
import com.jyt.partner.models.AddTaskCommentBody
import com.jyt.partner.models.AddFolderCommentBody
import com.jyt.partner.models.CompleteUploadBody
import com.jyt.partner.models.CompleteUploadResponse
import com.jyt.partner.models.FinishTaskBody
import com.jyt.partner.models.FolderMediaCommentsResponse
import com.jyt.partner.models.InitiateUploadResponse
import com.jyt.partner.models.RegisterFolderUploadBody
import com.jyt.partner.models.RegisterFolderUploadResponse
import com.jyt.partner.models.TaskCommentsResponse
import com.jyt.partner.models.UploadedPart
import com.jyt.partner.models.UploadPartsResponse
import com.jyt.partner.models.ProductionRunDetail
import com.jyt.partner.models.ProductionRunListResponse
import com.jyt.partner.models.ProfitShare
import com.jyt.partner.models.ProfitShareResponse
import com.jyt.partner.models.RecordSaleBody
import com.jyt.partner.models.RecordSaleResponse
import com.jyt.partner.models.ReceiveIncomingBody
import com.jyt.partner.models.RunCostSummary
import com.jyt.partner.models.RunCostSummaryResponse
import com.jyt.partner.models.ShippingRatesResponse
import com.jyt.partner.models.SharedFolder
import com.jyt.partner.models.SharedFolderDetailResponse
import com.jyt.partner.models.SharedFolderListResponse
import com.jyt.partner.models.AlbumReviewDetail
import com.jyt.partner.models.AlbumReviewListResponse
import com.jyt.partner.models.SaveAlbumCardBody
import com.jyt.partner.models.SharedFolderMediaFile
import com.jyt.partner.models.UploadFile
import com.jyt.partner.models.UploadFilesResponse
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.serializer
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import com.jyt.partner.models.ProposeOrderLinesBody
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

/**
 * The partner API client — the Kotlin counterpart of the iOS app's
 * PartnerAPI actor. All requests run against the /partners surface with
 * the JWT from the encrypted token store.
 *
 * URL building splits path and query explicitly (the iOS app learned this
 * the hard way: appending mangles the `?`); dates stay strings in the
 * models and parse through ApiDate, which takes ISO-8601 AND the JS
 * `Date.toString()` format some design routes emit.
 *
 * The token store and base URL sit behind small seams ([TokenAccess] /
 * [baseUrlOverride]) so the integration tests can drive the whole client
 * — OkHttp, serialization, auth headers, multipart — against a local
 * mock server on the JVM, no emulator.
 *
 * Session keep-alive: JWTs live one day. [refreshToken] swaps the stored
 * token for a fresh one (the backend accepts one up to 30 days expired),
 * and every authenticated call that gets a 401 refreshes once and retries
 * once. When that cannot recover the session, [sessionExpired] fires and
 * the call throws [PartnerException.SessionExpired].
 */
class PartnerApi private constructor(
    private val context: Context?,
    private val baseUrlOverride: String? = null,
    private val tokens: TokenAccess = RealTokenAccess,
) {

    /** The JWT store seam — the encrypted TokenStore in production, an
     *  in-memory map in tests. */
    internal interface TokenAccess {
        fun load(context: Context?): String?
        fun save(context: Context?, token: String)
        fun clear(context: Context?)

        /** When the token was last issued or refreshed (epoch millis). */
        fun lastRefreshAt(context: Context?): Long? = null
        fun saveLastRefreshAt(context: Context?, epochMillis: Long) {}
    }

    internal object RealTokenAccess : TokenAccess {
        override fun load(context: Context?): String? =
            context?.let { TokenStore.loadToken(it) }

        override fun save(context: Context?, token: String) {
            context?.let { TokenStore.saveToken(it, token) }
        }

        override fun clear(context: Context?) {
            context?.let { TokenStore.clearToken(it) }
        }

        override fun lastRefreshAt(context: Context?): Long? =
            context?.let { TokenStore.lastRefreshAt(it) }

        override fun saveLastRefreshAt(context: Context?, epochMillis: Long) {
            context?.let { TokenStore.saveLastRefreshAt(it, epochMillis) }
        }
    }

    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        explicitNulls = false
        // Wire contracts: default-valued fields (DeviceTokenBody.platform)
        // must still reach the server — the device-tokens zod makes
        // platform required, and kotlinx omits defaults without this.
        encodeDefaults = true
    }

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build()

    // ── Auth ────────────────────────────────────────────────────────────

    /** POST /auth/partner/emailpass — raw login so an unverified email
     *  surfaces as verificationRequired instead of an opaque 401.
     *  [twoStep] is set when a code is owed: NOT signed in, nothing stored. */
    data class LoginOutcome(
        val verificationRequired: Boolean,
        val email: String,
        val twoStep: TwoStepPending? = null,
    )

    @Serializable
    private data class LoginBody(val email: String, val password: String)

    suspend fun login(email: String, password: String): LoginOutcome {
        val answer = postSignIn(
            "auth/partner/emailpass",
            json.encodeToString(LoginBody.serializer(), LoginBody(email, password)),
        )
        return when (val outcome = TwoStep.signInOutcome(answer)) {
            is TwoStep.Outcome.VerifyEmail -> LoginOutcome(verificationRequired = true, email = email)
            is TwoStep.Outcome.CodeOwed ->
                LoginOutcome(verificationRequired = false, email = email, twoStep = outcome.pending)
            is TwoStep.Outcome.SignedIn -> {
                storeFreshToken(outcome.token)
                LoginOutcome(verificationRequired = false, email = email)
            }
            TwoStep.Outcome.Unusable -> throw PartnerException.InvalidResponse
        }
    }

    /** POST /auth/partner/phone-pin — phone number + 6-digit PIN (#2320).
     *  The backend reads the number in any format and locks it after 5 wrong PINs.
     *  Returns the pending second step when two-step sign-in is on (the same
     *  person as email + password, so the same rule), else null = signed in. */
    @Serializable
    private data class PhonePinBody(val phone: String, val pin: String)

    suspend fun loginWithPhone(phone: String, pin: String): TwoStepPending? {
        val answer = postSignIn(
            "auth/partner/phone-pin",
            json.encodeToString(PhonePinBody.serializer(), PhonePinBody(phone, pin)),
        )
        return when (val outcome = TwoStep.signInOutcome(answer)) {
            is TwoStep.Outcome.CodeOwed -> outcome.pending
            is TwoStep.Outcome.SignedIn -> {
                storeFreshToken(outcome.token)
                null
            }
            else -> throw PartnerException.InvalidResponse
        }
    }

    /** A sign-in POST. Sends `x-jyt-two-step: 1`: this build can ask for the
     *  code, so the server answers with the challenge instead of the "use the
     *  website" refusal it gives older builds. No stored token is sent. */
    private suspend fun postSignIn(path: String, body: String): JsonObject? {
        val request = Request.Builder().url(url(path))
            .header(TwoStep.CAPABLE_HEADER, "1")
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()
        val data = execute(request, retryOn401 = false)
        return runCatching { Json.parseToJsonElement(String(data)) }.getOrNull() as? JsonObject
    }

    @Serializable
    private data class TwoStepVerifyBody(val method: String, val code: String)

    /** POST /auth/mfa/challenges/:id/verify — the second step. The interim
     *  token rides on this one request only; a session is stored only when
     *  the server accepts the code. Throws [PartnerException.Http] otherwise. */
    suspend fun verifyTwoStep(pending: TwoStepPending, method: TwoStepMethod, code: String) {
        val answer = postObjectWith(
            pending.interimToken,
            "auth/mfa/challenges/${pending.challengeId}/verify",
            json.encodeToString(TwoStepVerifyBody.serializer(), TwoStepVerifyBody(method.wire, code.trim())),
        )
        val token = answer["token"] as? String
        if (token.isNullOrEmpty()) throw PartnerException.InvalidResponse
        storeFreshToken(token)
    }

    // ── Two-step sign-in: turning it on and off (Settings → Two-step sign-in) ──
    //
    // The answers below carry the authenticator key, recovery codes and a
    // sign-in token. They are read by hand (never through decodeBody, whose
    // failure log quotes the body) and none of them is ever logged.

    /** GET /partners/me/two-step — available? on? */
    suspend fun twoStepStatus(): TwoStepStatus =
        get<TwoStepStatusResponse>("partners/me/two-step").twoStep

    @Serializable
    private data class TwoStepStartBody(val provider: String, val issuer: String, val label: String)

    /**
     * Begin set-up: the server makes a key and returns it. A half-finished
     * earlier attempt is cleared first (the server allows one at a time, and
     * its key was never shown again anyway). [label] is what the authenticator
     * app shows beside the code.
     */
    suspend fun startTwoStep(label: String, pendingFactorId: String?): TwoStepStart {
        if (!pendingFactorId.isNullOrEmpty()) {
            execute(
                baseRequest("auth/mfa/factors/${urlEncode(pendingFactorId)}")
                    .delete("{}".toRequestBody("application/json".toMediaType())).build()
            )
        }
        val body = json.encodeToString(
            TwoStepStartBody.serializer(),
            TwoStepStartBody(provider = "totp", issuer = TwoStepSetup.ISSUER, label = label),
        )
        val answer = jsonObjectOf(
            execute(
                baseRequest("auth/mfa/factors")
                    .post(body.toRequestBody("application/json".toMediaType())).build()
            )
        )
        val factorId = (answer["mfa_factor"] as? JsonObject)?.stringOrNull("id")
        val secret = answer.stringOrNull("secret")
        val otpauthUrl = answer.stringOrNull("otpauth_url")
        if (factorId.isNullOrEmpty() || secret.isNullOrEmpty() || otpauthUrl.isNullOrEmpty()) {
            throw PartnerException.InvalidResponse
        }
        return TwoStepStart(factorId, secret, otpauthUrl)
    }

    @Serializable
    private data class TwoStepConfirmBody(@SerialName("factor_id") val factorId: String, val code: String)

    /**
     * POST /partners/me/two-step/confirm — the first code from the app turns
     * two-step sign-in ON. Returns the recovery codes, shown this once.
     *
     * From the moment it is on, the server refuses the token this session
     * holds; the answer carries a new one. It is stored BEFORE this returns,
     * and the whole call holds the refresh lock, so no refresh can run on the
     * old token in between (the server would refuse it and end the session).
     * Holding that lock is also why a 401 here is not retried: the retry
     * would wait on the lock this call holds. No token back is an error.
     */
    suspend fun confirmTwoStep(factorId: String, code: String): List<String> = refreshMutex.withLock {
        val body = json.encodeToString(
            TwoStepConfirmBody.serializer(),
            TwoStepConfirmBody(factorId, code.trim()),
        )
        val request = baseRequest("partners/me/two-step/confirm")
            .post(body.toRequestBody("application/json".toMediaType())).build()
        val answer = jsonObjectOf(execute(request, retryOn401 = false))
        val token = answer.stringOrNull("token")
        if (token.isNullOrBlank()) throw PartnerException.InvalidResponse
        storeFreshToken(token)
        recoveryCodesOf(answer)
    }

    /**
     * POST /auth/mfa/recovery-codes — fresh codes. The old ones stop working.
     *
     * Since Medusa 2.24 the server asks for a current code (authenticator or
     * recovery) before it replaces them, so a stolen session alone cannot
     * make codes that get past two-step sign-in. An empty body is a 400.
     */
    suspend fun newTwoStepRecoveryCodes(method: TwoStepMethod, code: String): List<String> {
        val body = json.encodeToString(
            TwoStepVerifyBody.serializer(),
            TwoStepVerifyBody(method.wire, code.trim()),
        )
        val request = baseRequest("auth/mfa/recovery-codes")
            .post(body.toRequestBody("application/json".toMediaType())).build()
        return recoveryCodesOf(jsonObjectOf(execute(request)))
    }

    /** DELETE /auth/mfa/factors/:id — turn it off. The server asks for a
     *  current code (authenticator or recovery) and checks it. */
    suspend fun turnOffTwoStep(factorId: String, method: TwoStepMethod, code: String) {
        val body = json.encodeToString(
            TwoStepVerifyBody.serializer(),
            TwoStepVerifyBody(method.wire, code.trim()),
        )
        execute(
            baseRequest("auth/mfa/factors/${urlEncode(factorId)}")
                .delete(body.toRequestBody("application/json".toMediaType())).build()
        )
    }

    private fun recoveryCodesOf(answer: JsonObject): List<String> =
        (answer["recovery_codes"] as? kotlinx.serialization.json.JsonArray).orEmpty()
            .mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content }

    fun logout() {
        tokens.clear(context)
        roleSignalsCache = null
    }

    suspend fun me(): PartnerMe = get("partners/me")

    /** #2942 — what this partner does; read once per session (it changes
     *  only when the partner starts doing something new). Dropped on
     *  sign-out and whenever a new token is stored. */
    @Volatile
    private var roleSignalsCache: PartnerRoleSignals? = null

    suspend fun roleSignals(): PartnerRoleSignals =
        roleSignalsCache ?: get<PartnerRoleSignalsResponse>("partners/role-signals").signals
            .also { roleSignalsCache = it }

    /** The cached signals, if this session has read them. */
    fun cachedRoleSignals(): PartnerRoleSignals? = roleSignalsCache

    // ── Sign-up + onboarding (#2717) ────────────────────────────────────

    /** What a new account needs next: verify the email, or it is signed in. */
    data class SignUpOutcome(val verificationRequired: Boolean)

    /**
     * Create a partner account — partner-ui's useRegisterPartner, in order:
     * 1. POST /auth/partner/emailpass/register (the login identity)
     * 2. POST /auth/partner/emailpass for a token with no partner yet
     * 3. POST /partners with that token ([handle] null = derived server-side)
     * 4. log in again: creating the partner marks a self-serve email verified,
     *    so this usually signs straight in. Only if the server still asks for
     *    verification is the email requested ("check your email").
     * The interim token is never stored: it carries no partner.
     */
    suspend fun signUp(
        email: String,
        password: String,
        businessName: String,
        firstName: String?,
        lastName: String?,
        termsVersion: String = com.jyt.partner.models.SELLER_TERMS_VERSION,
        handle: String? = null,
    ): SignUpOutcome {
        val creds = json.encodeToString(LoginBody.serializer(), LoginBody(email, password))
        try {
            postObjectWith(null, "auth/partner/emailpass/register", creds)
        } catch (e: PartnerException.Http) {
            // A retry after a half-finished sign-up: the login exists already.
            // Carry on — the login below checks the password.
            if (!e.serverMessage.contains("already exists", ignoreCase = true)) throw e
        }

        val login = postObjectWith(null, "auth/partner/emailpass", creds)
        val interim = login["token"] as? String ?: login["access_token"] as? String
            ?: throw PartnerException.InvalidResponse
        try {
            postObjectWith(
                interim,
                "partners",
                json.encodeToString(
                    CreatePartnerBody.serializer(),
                    CreatePartnerBody(
                        name = businessName,
                        handle = handle?.trim()?.ifEmpty { null },
                        admin = CreatePartnerBody.Admin(email, firstName, lastName),
                        // The screen only calls this once "I accept" is ticked.
                        terms = CreatePartnerBody.Terms(termsVersion),
                    ),
                ),
            )
        } catch (e: PartnerException.Http) {
            // This login already has a partner (an earlier attempt got this far).
            if (!e.serverMessage.contains("already authenticated as a partner", ignoreCase = true)) throw e
        }

        // The next login's token carries the partner — unless the server
        // still wants the email confirmed first.
        if (login(email, password).verificationRequired) {
            // Non-fatal: the "check your email" screen has a resend.
            runCatching { requestVerification(interim, email) }
            return SignUpOutcome(verificationRequired = true)
        }
        return SignUpOutcome(verificationRequired = false)
    }

    /** Resend the verification email: log in for a fresh interim token
     *  (the login itself answers verification_required), then ask for a code.
     *  Returns false when the email is already verified. */
    suspend fun resendVerification(email: String, password: String): Boolean {
        val creds = json.encodeToString(LoginBody.serializer(), LoginBody(email, password))
        val login = postObjectWith(null, "auth/partner/emailpass", creds)
        if (login["verification_required"] as? Boolean != true) return false
        val interim = login["token"] as? String ?: throw PartnerException.InvalidResponse
        requestVerification(interim, email)
        return true
    }

    private suspend fun requestVerification(token: String, email: String) {
        postObjectWith(
            token,
            "auth/verification/request",
            json.encodeToString(VerificationRequestBody.serializer(), VerificationRequestBody(email)),
        )
    }

    suspend fun partnerDetails(): PartnerDetails =
        get<PartnerDetailsResponse>("partners/details").partner

    /** #2732 — the seller and maker terms this partner has (not) accepted. */
    suspend fun termsStatus(): com.jyt.partner.models.TermsStatus? =
        get<com.jyt.partner.models.TermsResponse>("partners/details").terms

    /** Every terms document still to accept (seller terms, then supply terms). */
    suspend fun pendingTerms(): List<com.jyt.partner.models.PendingTerms> =
        get<com.jyt.partner.models.TermsResponse>("partners/details").pending()

    /** Accept the CURRENT version of one document; the server rejects any other. */
    suspend fun acceptTerms(
        version: String,
        kind: com.jyt.partner.models.TermsKind = com.jyt.partner.models.TermsKind.SELLER,
    ): com.jyt.partner.models.TermsStatus? =
        postDecoding<com.jyt.partner.models.TermsResponse>(
            "partners/terms/accept",
            json.encodeToString(
                com.jyt.partner.models.AcceptTermsBody.serializer(),
                com.jyt.partner.models.AcceptTermsBody(version, kind = kind.wire),
            ),
        ).terms

    suspend fun subscription(): com.jyt.partner.models.SubscriptionResponse = get("partners/subscription")

    /** #2732 — monthly bills (open + paid) and billing offers. */
    suspend fun billing(): com.jyt.partner.models.PartnerBillingResponse = get("partners/billing")

    /** The currency a partner types a NEW amount in when the record names none:
     *  their store's, or INR for a partner without a store. */
    suspend fun newAmountCurrency(): String = try {
        currencyCode(partnerStores().firstOrNull()?.defaultCurrency) ?: "INR"
    } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
    } catch (_: Exception) {
        "INR"
    }

    suspend fun partnerStores(): List<PartnerStoresResponse.StoreSummary> =
        get<PartnerStoresResponse>("partners/stores").stores

    /** The essentials step: who you are + your business name, and the flag
     *  that ends onboarding. Metadata merges server-side. */
    suspend fun saveEssentials(choice: WorkspaceChoice, businessName: String) {
        val body = EssentialsBody(
            workspaceType = choice.value,
            name = businessName,
            metadata = mapOf(
                "business_name" to JsonPrimitive(businessName),
                "onboarding_essentials_done" to JsonPrimitive(true),
            ),
        )
        val request = baseRequest("partners/update")
            .put(
                json.encodeToString(EssentialsBody.serializer(), body)
                    .toRequestBody("application/json".toMediaType())
            ).build()
        execute(request)
    }

    suspend fun createStore(body: CreateStoreBody) {
        post("partners/stores", json.encodeToString(CreateStoreBody.serializer(), body))
    }

    // ── #2717 Products in the seller's own store ─────────────────────────

    suspend fun storeProducts(storeId: String): StoreProductListResponse =
        get("partners/stores/$storeId/products")

    /** No sizes/colours: the quick route prices it in the store's currency,
     *  publishes it and seeds the stock at the store's warehouse. */
    suspend fun createQuickProduct(storeId: String, body: QuickProductBody): StoreProduct =
        postDecoding<CreateProductResponse>(
            "partners/stores/$storeId/products/quick",
            json.encodeToString(QuickProductBody.serializer(), body),
        ).product

    /** With sizes/colours: one variant per combination. */
    suspend fun createProductWithOptions(storeId: String, body: OptionsProductBody): StoreProduct =
        postDecoding<CreateProductResponse>(
            "partners/stores/$storeId/products",
            json.encodeToString(OptionsProductBody.serializer(), body),
        ).product

    // ── Open + edit a product; advanced create (#2992 steps) ────────────

    suspend fun storeProduct(storeId: String, productId: String): ProductDetail =
        get<ProductDetailResponse>("partners/stores/$storeId/products/$productId").product

    suspend fun storeVariant(storeId: String, productId: String, variantId: String): ProductVariantDetail =
        get<VariantDetailResponse>(
            "partners/stores/$storeId/products/$productId/variants/$variantId"
        ).variant

    suspend fun updateStoreProduct(storeId: String, productId: String, body: ProductUpdateBody) {
        post(
            "partners/stores/$storeId/products/$productId",
            json.encodeToString(ProductUpdateBody.serializer(), body),
        )
    }

    /** 🔴 [body] must carry EVERY price on the variant: the save replaces them all. */
    suspend fun updateStoreVariant(storeId: String, productId: String, variantId: String, body: VariantUpdateBody) {
        post("partners/stores/$storeId/products/$productId/variants/$variantId", body.toJson().toString())
    }

    /** Hand an auto-converted price to the partner: the daily FX re-rate then
     *  leaves it alone. Best effort, as partner web does it. */
    suspend fun detachPriceFxMeta(storeId: String, priceId: String) {
        execute(baseRequest("partners/stores/$storeId/prices/$priceId/fx-meta").delete().build())
    }

    /** Levels at the partner's own location only (the server filters). */
    suspend fun inventoryLevels(itemId: String): List<InventoryLevelsResponse.Level> =
        get<InventoryLevelsResponse>("partners/inventory-items/$itemId/levels")
            .inventoryLevels.orEmpty()

    suspend fun setInventoryLevel(itemId: String, locationId: String, stocked: Int) {
        post("partners/inventory-items/$itemId/levels/$locationId", """{"stocked_quantity":$stocked}""")
    }

    /** No level yet: the server puts it at the partner's own location. */
    suspend fun createInventoryLevel(itemId: String, stocked: Int) {
        post("partners/inventory-items/$itemId/levels/batch", createLevelBody(stocked).toString())
    }

    /** Set (not add) the stock of [itemId] at the partner's own warehouse. */
    suspend fun writeOwnStock(itemId: String, stocked: Int) {
        val level = inventoryLevels(itemId).firstOrNull()
        if (level != null) setInventoryLevel(itemId, level.locationId, stocked) else createInventoryLevel(itemId, stocked)
    }

    suspend fun optionPalettes(): List<OptionPalettesResponse.Palette> =
        get<OptionPalettesResponse>("partners/option-palettes").palettes.orEmpty()

    /** Null on a backend without #2992 (the field is new there). */
    suspend fun newProductShippingProfile(): ShippingProfilesPreviewResponse.Preview? =
        get<ShippingProfilesPreviewResponse>("partners/shipping-profiles").newProductShippingProfile

    suspend fun productTypes() = get<ProductTypesResponse>("partners/product-types?limit=100").choices
    suspend fun productCollections() = get<ProductCollectionsResponse>("partners/product-collections?limit=100").choices
    suspend fun productCategories() = get<ProductCategoriesResponse>("partners/product-categories?limit=100").choices
    suspend fun productTags() = get<ProductTagsResponse>("partners/product-tags?limit=100").choices

    /** Materials AND finished products: a kit can be another product's stock. */
    suspend fun partnerInventoryItems(): PartnerInventoryItemsResponse =
        get("partners/inventory-items?limit=1000&include_products=true")

    suspend fun createAdvancedProduct(storeId: String, body: AdvancedProductBody): StoreProduct =
        postDecoding<CreateProductResponse>("partners/stores/$storeId/products", body.toJson().toString()).product

    // ── Drop-ship (#2745): the product ships from a maker's warehouse ───

    /** [DropshipRead.RouteMissing] on a 404: an older server has no route. */
    suspend fun dropshipState(productId: String): DropshipRead = try {
        DropshipRead.State(get<DropshipStateResponse>("partners/products/$productId/dropship").dropship)
    } catch (e: PartnerException.Http) {
        if (e.status == 404) DropshipRead.RouteMissing else throw e
    }

    suspend fun dropshipMakers(q: String = ""): DropshipMakersResponse =
        get("partners/dropship-makers?q=${java.net.URLEncoder.encode(q, "UTF-8")}")

    /** No `supplier_pay`: the server keeps its own rule (a 20% cut by default). */
    suspend fun enableDropship(productId: String, supplierId: String): DropshipEnableResponse =
        postDecoding(
            "partners/products/$productId/dropship",
            kotlinx.serialization.json.buildJsonObject {
                put("supplier_partner_id", kotlinx.serialization.json.JsonPrimitive(supplierId))
            }.toString(),
        )

    /** Change what the maker is paid: the web's own call, the same maker with
     *  a new `supplier_pay`. The server validates the rule and answers with
     *  the state it stored. */
    suspend fun saveMakerPay(productId: String, supplierId: String, pay: com.jyt.partner.models.MakerPayRule): DropshipEnableResponse =
        postDecoding(
            "partners/products/$productId/dropship",
            kotlinx.serialization.json.buildJsonObject {
                put("supplier_partner_id", kotlinx.serialization.json.JsonPrimitive(supplierId))
                put("supplier_pay", pay.toJson())
            }.toString(),
        )

    suspend fun disableDropship(productId: String) {
        execute(baseRequest("partners/products/$productId/dropship").delete().build())
    }

    /** POST with an explicit token (or none) instead of the stored session —
     *  sign-up's interim token must never become the session, and a 401
     *  here is an answer, not an expired session. */
    private suspend fun postObjectWith(
        token: String?,
        path: String,
        body: String,
    ): Map<String, Any?> {
        val builder = Request.Builder().url(url(path))
            .post(body.toRequestBody("application/json".toMediaType()))
        token?.let { builder.header("Authorization", "Bearer $it") }
        val data = execute(builder.build(), retryOn401 = false)
        val obj = runCatching { Json.parseToJsonElement(String(data)) }.getOrNull() as? JsonObject
            ?: return emptyMap()
        return obj.mapValues { (_, v) ->
            (v as? JsonPrimitive)?.let { p ->
                when {
                    p.isString -> p.content
                    p.booleanOrNull != null -> p.booleanOrNull
                    else -> null
                }
            }
        }
    }

    // ── Session refresh ─────────────────────────────────────────────────

    /** What a refresh attempt came to. */
    enum class RefreshOutcome {
        /** A new token is stored. */
        REFRESHED,
        /** The server refused (401) — the session is over; the token is cleared. */
        REJECTED,
        /** Network down or the server erred (5xx, odd body) — the old token is kept. */
        FAILED,
    }

    private val refreshMutex = Mutex()

    private val _sessionExpired = MutableSharedFlow<Unit>(
        extraBufferCapacity = 1,
        onBufferOverflow = BufferOverflow.DROP_OLDEST,
    )

    /** Fires when an authenticated call got a 401 the refresh could not fix. */
    val sessionExpired: SharedFlow<Unit> = _sessionExpired.asSharedFlow()

    /** True when a token is stored and it was issued/refreshed more than
     *  [maxAgeMillis] ago, or when that time is unknown. */
    fun refreshDue(
        nowMillis: Long = System.currentTimeMillis(),
        maxAgeMillis: Long = REFRESH_INTERVAL_MILLIS,
    ): Boolean {
        if (tokens.load(context) == null) return false
        val last = tokens.lastRefreshAt(context) ?: return true
        return nowMillis - last > maxAgeMillis
    }

    /** POST /partners/auth/refresh with the stored token (it may be expired)
     *  and store the new one. Shares a mutex with the 401-retry refresh. */
    suspend fun refreshToken(): RefreshOutcome = refreshMutex.withLock {
        val current = tokens.load(context) ?: return@withLock RefreshOutcome.REJECTED
        refreshLocked(current)
    }

    /** Called under [refreshMutex]. Never goes through the 401-retry path. */
    private suspend fun refreshLocked(token: String): RefreshOutcome {
        val request = Request.Builder()
            .url(url("partners/auth/refresh"))
            .header("Authorization", "Bearer $token")
            .post("{}".toRequestBody("application/json".toMediaType()))
            .build()
        val (status, data) = try {
            send(request)
        } catch (e: java.io.IOException) {
            return RefreshOutcome.FAILED
        }
        if (status == 401) {
            // Only clear the token we tried to refresh — a newer sign-in stays.
            if (tokens.load(context) == token) tokens.clear(context)
            return RefreshOutcome.REJECTED
        }
        if (status !in 200..299) return RefreshOutcome.FAILED
        val fresh = runCatching {
            (Json.parseToJsonElement(String(data)).jsonObject["token"] as? JsonPrimitive)
                ?.takeIf { it.isString }?.content
        }.getOrNull()?.takeIf { it.isNotBlank() } ?: return RefreshOutcome.FAILED
        storeFreshToken(fresh)
        return RefreshOutcome.REFRESHED
    }

    private fun storeFreshToken(token: String) {
        roleSignalsCache = null
        tokens.save(context, token)
        tokens.saveLastRefreshAt(context, System.currentTimeMillis())
    }

    /** What [recoverFrom401] found. */
    private sealed interface Recovery {
        data class Retry(val token: String) : Recovery
        data object Expired : Recovery
        data object Unavailable : Recovery
    }

    /**
     * After [staleToken] drew a 401, make sure a usable token is stored.
     * Concurrent 401s queue on the mutex; those arriving after a successful
     * refresh see the token has changed and retry with it, no second refresh.
     */
    private suspend fun recoverFrom401(staleToken: String): Recovery = refreshMutex.withLock {
        val current = tokens.load(context) ?: return@withLock Recovery.Expired
        if (current != staleToken) return@withLock Recovery.Retry(current)
        when (refreshLocked(current)) {
            RefreshOutcome.REFRESHED ->
                tokens.load(context)?.let { Recovery.Retry(it) } ?: Recovery.Expired
            RefreshOutcome.REJECTED -> Recovery.Expired
            // Network/5xx — no verdict on the session, so don't sign out.
            RefreshOutcome.FAILED -> Recovery.Unavailable
        }
    }

    // ── Orders ──────────────────────────────────────────────────────────

    suspend fun orders(
        kind: String = "design",
        limit: Int = 20,
        offset: Int = 0,
        query: String? = null,
        /** The server hides cancelled work orders unless this is true. */
        includeCancelled: Boolean = false,
        /** Medusa order status: pending | completed | canceled | draft. */
        status: String? = null,
        /** #2948 — also the rows that are not numbered orders (designs not
         *  ordered yet, drop-ship, incoming deliveries). Only a screen that
         *  can show them asks. */
        extras: Boolean = false,
    ): PartnerOrderListResponse {
        var path = "partners/orders?kind=$kind&limit=$limit&offset=$offset"
        if (extras) path += "&extras=true"
        if (!query.isNullOrBlank()) path += "&q=${urlEncode(query)}"
        if (includeCancelled) path += "&include_cancelled=true"
        if (!status.isNullOrBlank()) path += "&status=$status"
        // Row by row: one row this build can't read must not fail the list.
        val data = execute(baseRequest(path).get().build())
        return decodeOrderList(json, String(data)) { index, reason ->
            Log.w("PartnerApi", "orders row $index unreadable: $reason")
        } ?: throw PartnerException.InvalidResponse
    }

    suspend fun order(id: String): PartnerOrder =
        get<PartnerOrderDetailResponse>("partners/orders/$id").order

    // ── Buying requests (#2856) ─────────────────────────────────────────

    /** role=buyer: what I asked JYT to source (with quotes); role=supplier:
     *  what I was invited to quote on (only my own supplier row). */
    suspend fun enquiries(
        role: String,
        limit: Int = 50,
        offset: Int = 0,
    ): com.jyt.partner.models.PartnerEnquiryListResponse =
        get("partners/enquiries?role=${urlEncode(role)}&limit=$limit&offset=$offset")

    suspend fun enquiry(id: String): com.jyt.partner.models.PartnerEnquiryDetailResponse =
        get("partners/enquiries/${urlEncode(id)}")

    /** Supplier: say I am not quoting. Only while my row is "invited". */
    suspend fun declineEnquiry(id: String): com.jyt.partner.models.PartnerEnquiryResponse =
        postDecoding("partners/enquiries/${urlEncode(id)}/decline")

    /** Buyer: accept a quote. A checkout link when the supplier has a shop,
     *  else null and JYT emails a payment link. */
    suspend fun acceptEnquiryQuote(
        enquiryId: String,
        quoteId: String,
    ): com.jyt.partner.models.AcceptEnquiryQuoteResponse =
        postDecoding("partners/enquiries/${urlEncode(enquiryId)}/quotes/${urlEncode(quoteId)}/accept", "{}")

    // ── Quotes (#1389) ──────────────────────────────────────────────────

    /** My own B2B quotes, newest first. Empty (not an error) without a store. */
    suspend fun quotes(
        limit: Int = 20,
        offset: Int = 0,
    ): com.jyt.partner.models.PartnerQuoteListResponse =
        get("partners/quotes?limit=$limit&offset=$offset")

    /** One quote with its lines, activity and (once accepted) payment schedule. */
    suspend fun quote(id: String): com.jyt.partner.models.PartnerQuoteDetailResponse =
        get("partners/quotes/${urlEncode(id)}")

    /** Withdraw my own quote: the buyer's link dies and its price list is
     *  deleted. The server refuses an accepted quote, with a message to show. */
    suspend fun revokeQuote(id: String) {
        post("partners/quotes/${urlEncode(id)}/revoke", "{}")
    }

    /** #2856 — the mint preflight: prices the basket and asks a carrier,
     *  writes nothing. The mint runs the same check server-side. */
    suspend fun quoteReadiness(
        body: com.jyt.partner.models.QuoteReadinessBody,
    ): com.jyt.partner.models.QuoteReadinessResponse =
        postDecoding(
            "partners/quotes/readiness",
            json.encodeToString(com.jyt.partner.models.QuoteReadinessBody.serializer(), body),
        )

    /** #2856 — send a quote on a buying request. Addressed to the producer
     *  by the server (no buyer email with an enquiry id). */
    suspend fun mintQuote(
        body: com.jyt.partner.models.MintQuoteBody,
    ): com.jyt.partner.models.MintQuoteResponse =
        postDecoding(
            "partners/quotes",
            json.encodeToString(com.jyt.partner.models.MintQuoteBody.serializer(), body),
        )

    // ── Designs & production runs ───────────────────────────────────────

    suspend fun designs(
        limit: Int = 20,
        offset: Int = 0,
        query: String? = null,
    ): PartnerDesignListResponse {
        var path = "partners/designs?limit=$limit&offset=$offset"
        if (!query.isNullOrBlank()) path += "&q=${urlEncode(query)}"
        return get(path)
    }

    suspend fun design(id: String): DesignDetail =
        get<DesignDetailResponse>("partners/designs/$id").design

    /** The design's moodboards from this partner's view: their own plus everyone else's (#2017). */
    suspend fun designMoodboards(id: String): MoodboardBoardsResponse =
        get("partners/designs/$id/moodboards")

    /** The design's steps, read here for their parcels. Only the design's
     *  owner may read it (404 otherwise). */
    suspend fun designPlan(id: String): com.jyt.partner.models.DesignPlan? =
        get<com.jyt.partner.models.DesignPlanResponse>("partners/designs/$id/plan").plan

    suspend fun productionRuns(
        designId: String? = null,
        limit: Int = 20,
        offset: Int = 0,
    ): ProductionRunListResponse {
        var path = "partners/production-runs?limit=$limit&offset=$offset"
        if (designId != null) path += "&design_id=$designId"
        return get(path)
    }

    suspend fun productionRun(id: String): ProductionRunDetail =
        get("partners/production-runs/$id")

    /** The hops this run's goods have made so far, newest first. */
    suspend fun runGoodsTransfers(runId: String): List<com.jyt.partner.models.GoodsTransfer> =
        runGoodsTransfersPage(runId).goodsTransfers

    /** The hops, and with them whether India Post can be used for this run. */
    suspend fun runGoodsTransfersPage(runId: String): com.jyt.partner.models.GoodsTransfersResponse =
        get("partners/production-runs/$runId/transfers")

    /** Send the run's goods where JYT said (the run's `send_to`): books the
     *  courier when one is named, else records the hop without one. */
    suspend fun createRunGoodsTransfer(
        runId: String,
        body: com.jyt.partner.models.CreateGoodsTransferBody,
    ): com.jyt.partner.models.CreatedGoodsTransfer =
        postDecoding<com.jyt.partner.models.CreateGoodsTransferResponse>(
            "partners/production-runs/$runId/transfers",
            json.encodeToString(com.jyt.partner.models.CreateGoodsTransferBody.serializer(), body),
        ).goodsTransfer

    /** The run's cost rollup — your rate and total, materials, cost per piece. */
    suspend fun productionRunCostSummary(id: String): RunCostSummary =
        get<RunCostSummaryResponse>("partners/production-runs/$id/cost-summary").costSummary

    /** The run's profit share (#2322): the percent, the sales, what we were
     *  paid and what is still owed. percent == null means no deal. */
    suspend fun profitShare(runId: String): ProfitShare =
        get<ProfitShareResponse>("partners/production-runs/$runId/profit-share").profitShare

    /** Report pieces sold from the run. Returns the whole profit share as
     *  it stands after the sale (the route's 201 body carries it). A 400
     *  for selling more than the run's pieces surfaces as the server's message. */
    suspend fun reportProfitShareSale(runId: String, body: RecordSaleBody): RecordSaleResponse =
        postDecoding(
            "partners/production-runs/$runId/profit-share/sales",
            json.encodeToString(RecordSaleBody.serializer(), body),
        )

    // ── Adding materials (catalog or the partner's own shelf) ───────────

    /** Raw materials the partner may use: the catalog plus their own local
     *  materials (other partners' are hidden by the server). */
    suspend fun materialCatalog(
        query: String? = null,
        limit: Int = 30,
        offset: Int = 0,
    ): CatalogMaterialListResponse {
        var path = "partners/inventory-items/raw-materials?limit=$limit&offset=$offset"
        if (!query.isNullOrBlank()) path += "&q=${urlEncode(query.trim())}"
        return get(path)
    }

    /** Add a material to a run the partner holds. A 400 for a completed or
     *  cancelled run surfaces as the server's message. */
    suspend fun addRunMaterial(runId: String, body: AddMaterialBody): AddRunMaterialResponse =
        postAfterWrite(
            "partners/production-runs/$runId/materials",
            json.encodeToString(AddMaterialBody.serializer(), body),
        ) { AddRunMaterialResponse() }

    /** Add a material to a design the partner OWNS. */
    suspend fun addDesignMaterial(designId: String, body: AddMaterialBody): AddDesignMaterialResponse =
        postAfterWrite(
            "partners/designs/$designId/materials",
            json.encodeToString(AddMaterialBody.serializer(), body),
        ) { AddDesignMaterialResponse() }

    /** POST whose write has landed once it returns 2xx: an odd reply decodes
     *  to [fallback] instead of throwing, so the partner never retries (and
     *  adds the material twice) over a parse surprise. */
    private suspend inline fun <reified T> postAfterWrite(path: String, body: String, fallback: () -> T): T {
        val request = baseRequest(path)
            .post(body.toRequestBody("application/json".toMediaType())).build()
        val data = execute(request)
        return try {
            json.decodeFromString<T>(String(data))
        } catch (e: kotlinx.serialization.SerializationException) {
            Log.w("PartnerApi", "add-material reply not decoded: ${e.message?.take(160)}")
            fallback()
        } catch (e: IllegalArgumentException) {
            fallback()
        }
    }

    // ── Run lifecycle actions ────────────────────────────────────────────

    suspend fun acceptRun(id: String) {
        post("partners/production-runs/$id/accept")
    }

    suspend fun startRun(id: String) {
        post("partners/production-runs/$id/start")
    }

    @Serializable
    private data class FinishBody(val notes: String? = null)

    suspend fun finishRun(id: String, notes: String?) {
        post(
            "partners/production-runs/$id/finish",
            json.encodeToString(
                FinishBody.serializer(),
                FinishBody(notes?.takeIf { it.isNotBlank() })
            )
        )
    }

    @Serializable
    data class ConsumptionEntry(
        @SerialName("inventory_item_id") val inventoryItemId: String? = null,
        val quantity: Double,
        /**
         * What [quantity] measures: "total" (all this run used) or "per_piece".
         * Without it the server never takes the material off stock.
         */
        @SerialName("quantity_basis") val quantityBasis: String? = null,
        @SerialName("unit_cost") val unitCost: Double? = null,
        @SerialName("unit_of_measure") val unitOfMeasure: String? = null,
        @SerialName("consumption_type") val consumptionType: String? = null,
        val notes: String? = null,
    )

    @Serializable
    data class CompleteRunBody(
        @SerialName("produced_quantity") val producedQuantity: Int? = null,
        @SerialName("rejected_quantity") val rejectedQuantity: Int? = null,
        @SerialName("rejection_reason") val rejectionReason: String? = null,
        @SerialName("rejection_notes") val rejectionNotes: String? = null,
        @SerialName("partner_cost_estimate") val partnerCostEstimate: Double? = null,
        @SerialName("cost_type") val costType: String? = null,
        @SerialName("allow_shortfall") val allowShortfall: Boolean? = null,
        val notes: String? = null,
        val consumptions: List<ConsumptionEntry>? = null,
        /** Which sizes/colours were made — required when the run is for several (#2271). */
        @SerialName("produced_output") val producedOutput: List<com.jyt.partner.models.OutputLine>? = null,
    )

    // ── Payments ────────────────────────────────────────────────────────

    /** The partner's payment requests, newest first, each with its items. */
    suspend fun paymentSubmissions(limit: Int = 50): PaymentSubmissionListResponse =
        get("partners/payment-submissions?limit=$limit")

    suspend fun paymentSubmission(id: String): PaymentSubmission =
        get<PaymentSubmissionResponse>("partners/payment-submissions/$id").paymentSubmission

    /** Draft → Pending. Only a Draft can be submitted. */
    suspend fun submitPaymentSubmission(id: String, notes: String?) {
        post(
            "partners/payment-submissions/$id/submit",
            json.encodeToString(SubmitPaymentBody.serializer(), SubmitPaymentBody(notes?.takeIf { it.isNotBlank() })),
        )
    }

    /** Completed runs with what each would bill, including blocked ones. */
    suspend fun payableRuns(): PayableRunsResponse =
        get("partners/payment-submissions/payable-runs")

    /** Lands as Pending (a partner-created request is submitted at once). */
    suspend fun createPaymentSubmission(body: CreatePaymentSubmissionBody) {
        post(
            "partners/payment-submissions",
            json.encodeToString(CreatePaymentSubmissionBody.serializer(), body),
        )
    }

    /** Payouts made to this partner. The id must be the signed-in partner's. */
    suspend fun partnerPayments(partnerId: String, limit: Int = 50): PartnerPaymentsResponse =
        get("partners/$partnerId/payments?limit=$limit")

    suspend fun completeRun(id: String, body: CompleteRunBody) {
        post(
            "partners/production-runs/$id/complete",
            json.encodeToString(CompleteRunBody.serializer(), body)
        )
    }

    // ── Media upload ────────────────────────────────────────────────────
    // Two-step like the web: multipart upload → attach to the design.

    class MediaPart(
        val filename: String,
        val mimeType: String,
        val bytes: ByteArray,
    )

    suspend fun uploadRunMedia(runId: String, parts: List<MediaPart>): List<UploadFile> {
        val boundary = "JYTPartnerBoundary-${java.util.UUID.randomUUID()}"
        var payload = ByteArray(0)
        for (part in parts) {
            payload += "--$boundary\r\n".toByteArray()
            payload += "Content-Disposition: form-data; name=\"files\"; filename=\"${part.filename}\"\r\n".toByteArray()
            payload += "Content-Type: ${part.mimeType}\r\n\r\n".toByteArray()
            payload += part.bytes
            payload += "\r\n".toByteArray()
        }
        payload += "--$boundary--\r\n".toByteArray()

        val mediaType = "multipart/form-data; boundary=$boundary".toMediaType()
        val request = baseRequest("partners/production-runs/$runId/media")
            .post(payload.toRequestBody(mediaType)).build()
        val data = execute(request)
        return decodeBody<UploadFilesResponse>(data).files
    }

    /** Attach freshly uploaded files to the run's design. */
    suspend fun attachRunMedia(runId: String, files: List<UploadFile>) {
        val body = AttachMediaBody(
            mediaFiles = files.map { AttachMediaFile(id = it.id, url = it.url) }
        )
        post(
            "partners/production-runs/$runId/media/attach",
            json.encodeToString(AttachMediaBody.serializer(), body)
        )
    }

    // ── Inventory orders ────────────────────────────────────────────────

    suspend fun inventoryOrders(
        limit: Int = 20,
        offset: Int = 0,
        status: String? = null,
        query: String? = null,
    ): PartnerInventoryOrderListResponse {
        var path = "partners/inventory-orders?limit=$limit&offset=$offset"
        if (!status.isNullOrBlank()) path += "&status=${urlEncode(status)}"
        if (!query.isNullOrBlank()) path += "&q=${urlEncode(query)}"
        return get(path)
    }

    suspend fun inventoryOrder(id: String): PartnerInventoryOrder =
        get<PartnerInventoryOrderDetailResponse>("partners/inventory-orders/$id").inventoryOrder

    suspend fun inventoryOrderCharges(id: String): InventoryOrderChargesResponse =
        get("partners/inventory-orders/$id/charges")

    /** #1752/#2659 — PROPOSE the order's lines: edit quantities/prices,
     *  remove a line, add an item the order doesn't list, attach photos.
     *  Staged only; an admin approves before anything changes. */
    suspend fun proposeInventoryOrderLines(id: String, body: ProposeOrderLinesBody) {
        val request = baseRequest("partners/inventory-orders/$id/order-lines")
            .put(
                json.encodeToString(ProposeOrderLinesBody.serializer(), body)
                    .toRequestBody("application/json".toMediaType())
            ).build()
        execute(request)
    }

    /** #2659 — upload photos to storage (`POST /partners/uploads`, multipart
     *  `files`) and get their public URLs back. */
    suspend fun uploadPartnerFiles(parts: List<MediaPart>): List<UploadFile> {
        val boundary = "JYTPartnerBoundary-${java.util.UUID.randomUUID()}"
        var payload = ByteArray(0)
        for (part in parts) {
            payload += "--$boundary\r\n".toByteArray()
            payload += "Content-Disposition: form-data; name=\"files\"; filename=\"${part.filename}\"\r\n".toByteArray()
            payload += "Content-Type: ${part.mimeType}\r\n\r\n".toByteArray()
            payload += part.bytes
            payload += "\r\n".toByteArray()
        }
        payload += "--$boundary--\r\n".toByteArray()
        val request = baseRequest("partners/uploads")
            .post(payload.toRequestBody("multipart/form-data; boundary=$boundary".toMediaType()))
            .build()
        return decodeBody<UploadFilesResponse>(execute(request)).files
    }

    /** Pending → Processing — the partner acknowledges the commission. */
    suspend fun startInventoryOrder(id: String) {
        post("partners/inventory-orders/$id/start")
    }

    /** Partial → Ready for Delivery — goods packed. The backend allows it
     *  ONLY from Partial (a delivery must be recorded first; a full delivery
     *  goes straight to Shipped), and 400s from any other status. */
    suspend fun markInventoryOrderReadyForDelivery(id: String) {
        post("partners/inventory-orders/$id/ready-for-delivery")
    }

    /** The goods receipt: what was actually delivered, per line. */
    suspend fun completeInventoryOrder(id: String, body: CompleteInventoryOrderBody) {
        post(
            "partners/inventory-orders/$id/complete",
            json.encodeToString(CompleteInventoryOrderBody.serializer(), body)
        )
    }

    /** Courier quotes for the order's shipment, so the partner can choose one.
     *  Every refinement is optional; blanks are left off the query. */
    suspend fun inventoryOrderShippingRates(
        orderId: String,
        carrier: String,
        weightGrams: Int? = null,
        length: Double? = null,
        breadth: Double? = null,
        height: Double? = null,
    ): ShippingRatesResponse {
        var path = "partners/inventory-orders/$orderId/shiprocket-rates?carrier=${urlEncode(carrier)}"
        weightGrams?.let { path += "&weight_grams=$it" }
        length?.let { path += "&length=${plainNumber(it)}" }
        breadth?.let { path += "&breadth=${plainNumber(it)}" }
        height?.let { path += "&height=${plainNumber(it)}" }
        return get(path)
    }

    /** The carriers this order can ship with, and what each supports
     *  (live rates, pickup, or booked by our team). */
    suspend fun inventoryOrderShipmentCarriers(orderId: String): ShipmentCarriersResponse =
        get("partners/inventory-orders/$orderId/shipment-carriers")

    /** Book the carrier shipment (AWB + label, pickup on the given date). For
     *  a manual carrier (India Post) nothing is booked: the row comes back
     *  `booking_pending` with no AWB, and a second open request is a 409. */
    suspend fun createInventoryOrderShipment(
        orderId: String,
        body: CreateShipmentBody,
    ): CreatedShipment {
        val request = baseRequest("partners/inventory-orders/$orderId/shipment")
            .post(
                json.encodeToString(CreateShipmentBody.serializer(), body)
                    .toRequestBody("application/json".toMediaType())
            ).build()
        return decodeBody<CreateShipmentResponse>(execute(request)).shipment
    }

    /** A fresh printable label for a shipment (Delhivery's PDF link expires after 24h). */
    suspend fun inventoryShipmentLabel(orderId: String, shipmentId: String): ShipmentLabel =
        get("partners/inventory-orders/$orderId/shipments/$shipmentId/label")

    /** Book the courier pickup for a shipment that has none yet. */
    suspend fun bookInventoryShipmentPickup(
        orderId: String,
        shipmentId: String,
        body: BookPickupBody,
    ): PickupBooking {
        val request = baseRequest("partners/inventory-orders/$orderId/shipments/$shipmentId/pickup")
            .post(
                json.encodeToString(BookPickupBody.serializer(), body)
                    .toRequestBody("application/json".toMediaType())
            ).build()
        return decodeBody<BookPickupResponse>(execute(request)).pickup
    }

    // ── Incoming deliveries (#2286) ──────────────────────────────────────
    // The other side of the inventory orders: goods delivered TO this
    // partner's warehouse, whoever supplies them.

    /** Default lists only what is still outstanding; all=true includes
     *  fully received orders too. */
    suspend fun incomingDeliveries(all: Boolean = false): IncomingDeliveriesResponse =
        get(if (all) "partners/incoming-deliveries?all=true" else "partners/incoming-deliveries")

    /** The receiving partner states what arrived, per line. */
    suspend fun receiveIncomingDelivery(orderId: String, body: ReceiveIncomingBody) {
        post(
            "partners/incoming-deliveries/$orderId/receive",
            json.encodeToString(ReceiveIncomingBody.serializer(), body)
        )
    }

    // ── Assigned tasks (individual persona) ─────────────────────────────
    // The /partners/assigned-tasks surface — same endpoints the partner-ui
    // Tasks pages ride on. A partner sees the tasks linked to them, moves
    // them accept → finish, completes subtasks and keeps a comment thread.

    /** Every task assigned to this partner, subtasks included, with the
     *  production run each is done for (when it has one). */
    suspend fun assignedTasks(): PartnerTaskListResponse =
        get("partners/assigned-tasks")

    suspend fun assignedTask(taskId: String): PartnerTask =
        get<PartnerTaskDetailResponse>("partners/assigned-tasks/$taskId").task

    /** pending/assigned → accepted. A 409 means the task moved already. */
    suspend fun acceptTask(taskId: String): PartnerTaskActionResponse =
        postDecoding("partners/assigned-tasks/$taskId/accept")

    /** accepted/in_progress → finished. The cost is optional; when given it
     *  is recorded in [currency], the one the form showed the partner. */
    suspend fun finishTask(taskId: String, actualCost: Double?, currency: String): PartnerTaskActionResponse {
        val body = if (actualCost != null && actualCost > 0) {
            FinishTaskBody(actualCost = actualCost, costCurrency = currency.lowercase())
        } else {
            FinishTaskBody()
        }
        return postDecoding(
            "partners/assigned-tasks/$taskId/finish",
            json.encodeToString(FinishTaskBody.serializer(), body),
        )
    }

    suspend fun taskComments(taskId: String): TaskCommentsResponse =
        get("partners/assigned-tasks/$taskId/comments")

    suspend fun addTaskComment(taskId: String, comment: String): PartnerTaskActionResponse =
        postDecoding(
            "partners/assigned-tasks/$taskId/comments",
            json.encodeToString(AddTaskCommentBody.serializer(), AddTaskCommentBody(comment)),
        )

    /** Marks one subtask done; the parent may complete itself server-side. */
    suspend fun completeTaskSubtask(taskId: String, subtaskId: String) {
        post("partners/assigned-tasks/$taskId/subtasks/$subtaskId/complete")
    }

    // ── Album reviews (#2909) ────────────────────────────────────────────
    // Photos JYT asked this partner about: spinning + ₹ ranges per piece.

    // #3041 — everything waiting on this partner, and the bell.

    suspend fun asks(): com.jyt.partner.models.PartnerAsksResponse =
        get("partners/asks")

    suspend fun notifications(limit: Int = 30, offset: Int = 0): com.jyt.partner.models.PartnerNotificationListResponse =
        get("partners/notifications?limit=$limit&offset=$offset")

    suspend fun unreadNotifications(): com.jyt.partner.models.PartnerNotificationsUnread =
        get("partners/notifications/unread")

    /** Marks every bell row read (one last-seen time per partner). */
    suspend fun markNotificationsRead() {
        post("partners/notifications/read")
    }

    suspend fun albumReviews(): AlbumReviewListResponse =
        get("partners/album-review-links")

    suspend fun albumReview(linkId: String): AlbumReviewDetail =
        get("partners/album-review-links/$linkId")

    /** Saves one piece (all its photos get the answer) and returns the whole review. */
    suspend fun saveAlbumCard(linkId: String, body: SaveAlbumCardBody): AlbumReviewDetail =
        postDecoding(
            "partners/album-review-links/$linkId/cards",
            json.encodeToString(SaveAlbumCardBody.serializer(), body),
        )

    // ── Shared folders (individual persona) ──────────────────────────────
    // Media folders assigned to this partner: list them, browse their
    // files, and add media through the S3 multipart presigned flow below.

    suspend fun sharedFolders(): SharedFolderListResponse =
        get("partners/shared-folders")

    suspend fun sharedFolder(folderId: String): SharedFolder =
        get<SharedFolderDetailResponse>("partners/shared-folders/$folderId").sharedFolder

    suspend fun folderMediaComments(folderId: String, mediaId: String): FolderMediaCommentsResponse =
        get("partners/shared-folders/$folderId/media/$mediaId/comments")

    suspend fun addFolderMediaComment(folderId: String, mediaId: String, content: String) {
        post(
            "partners/shared-folders/$folderId/media/$mediaId/comments",
            json.encodeToString(AddFolderCommentBody.serializer(), AddFolderCommentBody(content)),
        )
    }

    /** A file to land in a folder: a display name, its MIME type, its
     *  size in bytes, and a way to read its [partIndex]-th chunk of
     *  [partSize] bytes. Reading per part (instead of one readBytes)
     *  keeps large videos out of the heap. */
    class FolderUploadInput(
        val name: String,
        val mimeType: String,
        val size: Long,
        private val open: () -> java.io.InputStream,
    ) {
        fun readPart(partIndex: Int, partSize: Long): ByteArray =
            open().use { stream ->
                var toSkip = partIndex * partSize
                while (toSkip > 0) {
                    val skipped = stream.skip(toSkip)
                    if (skipped <= 0) break
                    toSkip -= skipped
                }
                val buffer = java.io.ByteArrayOutputStream()
                val chunk = ByteArray(64 * 1024)
                var remaining = partSize
                while (remaining > 0) {
                    val read = stream.read(chunk, 0, minOf(chunk.size.toLong(), remaining).toInt())
                    if (read <= 0) break
                    buffer.write(chunk, 0, read)
                    remaining -= read
                }
                buffer.toByteArray()
            }
    }

    /**
     * The full folder upload, the Kotlin counterpart of the partner-ui's
     * SharedFolderDetail handler: initiate → presigned part URLs → PUT the
     * parts to S3 → complete → register against the folder. [onProgress]
     * reports 0..100 across all parts. The S3 PUTs carry no auth header —
     * the URL's signature is the credential.
     */
    /**
     * Steps 1–5 of the folder upload on their own: initiate → presigned part
     * URLs → PUT the parts straight to storage → complete. Returns the file's
     * public URL. The bytes never pass through our API (or Cloudflare's
     * 100 MB proxy cap in front of it) — only the small JSON calls do.
     */
    suspend fun uploadToStorage(file: FolderUploadInput, onProgress: (Int) -> Unit = {}): String =
        uploadToStorageSession(file, onProgress).s3.location

    private suspend fun uploadToStorageSession(
        file: FolderUploadInput,
        onProgress: (Int) -> Unit,
    ): CompleteUploadResponse {
        onProgress(0)
        // 1. Initiate the multipart session.
        val init = postDecoding<InitiateUploadResponse>(
            "partners/medias/uploads/initiate",
            json.encodeToString(
                InitiateBody.serializer(),
                InitiateBody(file.name, file.mimeType, file.size),
            ),
        )
        val partSize = init.partSize.takeIf { it > 0 } ?: (8L * 1024 * 1024)
        val totalParts = if (file.size <= 0) 1 else maxOf(1, ((file.size + partSize - 1) / partSize).toInt())

        // 2–4. Presign parts in batches, PUT each to S3, keep the ETags.
        val etags = mutableMapOf<Int, String>()
        val batchSize = 4
        var partNumber = 1
        while (partNumber <= totalParts) {
            val batch = (partNumber..minOf(partNumber + batchSize - 1, totalParts)).toList()
            val partsRes = postDecoding<UploadPartsResponse>(
                "partners/medias/uploads/parts",
                json.encodeToString(
                    PartsBody.serializer(),
                    PartsBody(init.uploadId, init.key, batch),
                ),
            )
            val urlByPart = partsRes.urls.associate { it.partNumber to it.url }
            for (pn in batch) {
                val url = urlByPart[pn] ?: throw PartnerException.InvalidResponse
                val bytes = file.readPart(pn - 1, partSize)
                val etag = putToS3(url, bytes)
                etags[pn] = etag
                onProgress((etags.size * 100) / totalParts)
            }
            partNumber += batchSize
        }

        // 5. Complete the multipart session.
        return postDecoding<CompleteUploadResponse>(
            "partners/medias/uploads/complete",
            json.encodeToString(
                CompleteUploadBody.serializer(),
                CompleteUploadBody(
                    uploadId = init.uploadId,
                    key = init.key,
                    parts = etags.toSortedMap().map { (pn, tag) -> UploadedPart(pn, tag) },
                    name = file.name,
                    type = file.mimeType,
                    size = file.size,
                ),
            ),
        )
    }

    suspend fun uploadToSharedFolder(
        folderId: String,
        file: FolderUploadInput,
        onProgress: (Int) -> Unit = {},
    ): SharedFolderMediaFile? {
        val complete = uploadToStorageSession(file, onProgress)

        // 6. Register the file against the folder.
        val registered = postDecoding<RegisterFolderUploadResponse>(
            "partners/shared-folders/$folderId/upload",
            json.encodeToString(
                RegisterFolderUploadBody.serializer(),
                RegisterFolderUploadBody(
                    key = complete.s3.key,
                    url = complete.s3.location,
                    filename = file.name,
                    mimeType = file.mimeType,
                    size = file.size,
                ),
            ),
        )
        onProgress(100)
        return registered.mediaFile
    }

    @Serializable
    private data class InitiateBody(val name: String, val type: String, val size: Long)

    @Serializable
    private data class PartsBody(
        @SerialName("uploadId") val uploadId: String,
        val key: String,
        val partNumbers: List<Int>,
    )

    /** PUT a part to its presigned URL and return the S3 ETag, unquoted —
     *  the complete call rejects the quoted form. A dedicated client: part
     *  bodies are megabytes, and the shared client's shorter timeouts are
     *  tuned for JSON round trips, not slow uplinks. */
    private val s3Client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            // Parts can be ~8MB; a slow uplink needs minutes, not seconds.
            .writeTimeout(5, TimeUnit.MINUTES)
            .readTimeout(5, TimeUnit.MINUTES)
            .build()
    }

    private suspend fun putToS3(url: String, bytes: ByteArray): String {
        val request = Request.Builder()
            .url(url)
            .put(bytes.toRequestBody(null))
            .build()
        return withContext(Dispatchers.IO) {
            s3Client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    throw PartnerException.Http(response.code, "Upload to storage failed")
                }
                (response.header("ETag") ?: "").replace("\"", "")
            }
        }
    }

    // ── Push device tokens ───────────────────────────────────────────────
    // The backend's notification-push provider fans out to whatever the
    // app registers here (POST /partners/device-tokens, which upserts).

    @Serializable
    private data class DeviceTokenBody(
        val token: String,
        val platform: String = "android",
        val app_version: String? = null,
    )

    suspend fun registerDeviceToken(token: String, appVersion: String? = null) {
        post(
            "partners/device-tokens",
            json.encodeToString(
                DeviceTokenBody.serializer(),
                DeviceTokenBody(token, app_version = appVersion)
            )
        )
    }

    @Serializable
    private data class UnregisterBody(val token: String)

    suspend fun unregisterDeviceToken(token: String) {
        val request = baseRequest("partners/device-tokens")
            .delete(
                json.encodeToString(UnregisterBody.serializer(), UnregisterBody(token))
                    .toRequestBody("application/json".toMediaType())
            ).build()
        execute(request)
    }

    // ── Assistant (chat) ────────────────────────────────────────────────
    // The partner web assistant's endpoints, all registered with
    // authenticate("partner", ["session", "bearer"]) in the backend's
    // middlewares.ts. Wire format and approval flow: assistant/AssistantProtocol.

    /** Long enough for a slow model's first token or a slow approved tool
     *  (a courier booking); the chat stream also gets a keep-alive every 15 s. */
    private val streamClient: OkHttpClient by lazy {
        client.newBuilder().readTimeout(120, TimeUnit.SECONDS).build()
    }

    /**
     * Opens POST /partners/assistant/chat and returns the live 2xx response;
     * the caller reads it with UiMessageStream.read and closes it. [onCall]
     * gets each OkHttp call as it starts so the caller can cancel it (Stop,
     * leaving the screen). A 401 is handled exactly like [execute]: refresh
     * once, retry once, otherwise [sessionExpired] fires.
     */
    suspend fun openAssistantChat(body: String, onCall: (okhttp3.Call) -> Unit): okhttp3.Response {
        val request = baseRequest("partners/assistant/chat")
            .header("Accept", "text/event-stream")
            .post(body.toRequestBody("application/json".toMediaType()))
            .build()
        val first = openStreaming(request, onCall)
        if (first.isSuccessful) return first
        val status = first.code
        val text = first.use { it.body?.string().orEmpty() }

        val sentToken = request.header("Authorization")?.removePrefix("Bearer ")
        if (status != 401 || sentToken.isNullOrBlank()) throw httpError(status, text)
        val token = when (val recovery = recoverFrom401(sentToken)) {
            is Recovery.Retry -> recovery.token
            Recovery.Expired -> {
                _sessionExpired.tryEmit(Unit)
                throw PartnerException.SessionExpired
            }
            Recovery.Unavailable -> throw httpError(status, text)
        }
        val retry = openStreaming(
            request.newBuilder().header("Authorization", "Bearer $token").build(),
            onCall,
        )
        if (retry.isSuccessful) return retry
        val retryStatus = retry.code
        val retryText = retry.use { it.body?.string().orEmpty() }
        if (retryStatus == 401) {
            _sessionExpired.tryEmit(Unit)
            throw PartnerException.SessionExpired
        }
        throw httpError(retryStatus, retryText)
    }

    private suspend fun openStreaming(request: Request, onCall: (okhttp3.Call) -> Unit): okhttp3.Response =
        withContext(Dispatchers.IO) {
            val call = streamClient.newCall(request)
            onCall(call)
            call.execute()
        }

    /**
     * Run an APPROVED sensitive tool: POST /partners/mcp, JSON-RPC
     * `tools/call` with the model's exact arguments plus `confirm: true` —
     * the same single sanctioned path partner web uses. Returns the tool's
     * own result object (`{ok, tool, data?, error?, …}`).
     */
    suspend fun runAssistantTool(name: String, args: JsonObject?): JsonObject {
        val request = baseRequest("partners/mcp")
            .header("Accept", "application/json, text/event-stream")
            .post(
                com.jyt.partner.assistant.AssistantProtocol.mcpToolCallBody(name, args)
                    .toRequestBody("application/json".toMediaType())
            ).build()
        // A 401 is refreshed and retried like any call (nothing ran on a 401);
        // any other failure is thrown, never re-sent — the tool may have run.
        val bytes = execute(request, http = streamClient)
        return com.jyt.partner.assistant.AssistantProtocol.parseMcpResult(String(bytes))
    }

    /** Photos for the next chat turn → the partner's assistant media folder
     *  (POST /partners/assistant/attachments, multipart `files` +
     *  `conversation_id` = the thread key, as the web sends). */
    suspend fun uploadAssistantAttachments(
        parts: List<MediaPart>,
        threadKey: String,
    ): List<com.jyt.partner.assistant.AssistantAttachment> {
        val form = okhttp3.MultipartBody.Builder().setType(okhttp3.MultipartBody.FORM)
        for (part in parts) {
            form.addFormDataPart("files", part.filename, part.bytes.toRequestBody(part.mimeType.toMediaType()))
        }
        form.addFormDataPart("conversation_id", threadKey)
        val request = baseRequest("partners/assistant/attachments").post(form.build()).build()
        val obj = runCatching { Json.parseToJsonElement(String(execute(request))).jsonObject }
            .getOrNull() ?: throw PartnerException.InvalidResponse
        val list = (obj["attachments"] as? kotlinx.serialization.json.JsonArray).orEmpty()
            .mapNotNull { com.jyt.partner.assistant.AssistantAttachment.fromUploadJson(it) }
        if (list.isEmpty()) throw PartnerException.Http(500, "Upload succeeded but returned no file")
        return list
    }

    suspend fun assistantConversations(): List<com.jyt.partner.assistant.ConversationSummary> {
        val obj = jsonObjectOf(execute(baseRequest("partners/assistant/conversations").get().build()))
        return (obj["conversations"] as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { row ->
            val o = row as? JsonObject ?: return@mapNotNull null
            val id = o.stringOrNull("id") ?: return@mapNotNull null
            com.jyt.partner.assistant.ConversationSummary(
                id = id,
                title = o.stringOrNull("title") ?: "New chat",
                updatedAt = o.stringOrNull("updated_at"),
            )
        }
    }

    suspend fun assistantConversation(id: String): com.jyt.partner.assistant.StoredConversation {
        val obj = jsonObjectOf(execute(baseRequest("partners/assistant/conversations/$id").get().build()))
        val conv = obj["conversation"] as? JsonObject ?: throw PartnerException.InvalidResponse
        var n = 0
        val messages = (conv["messages"] as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull {
            com.jyt.partner.assistant.ChatMessage.fromJson(it) { "stored-${n++}" }
        }
        return com.jyt.partner.assistant.StoredConversation(
            id = conv.stringOrNull("id") ?: id,
            title = conv.stringOrNull("title") ?: "New chat",
            messages = messages,
            threadKey = (conv["metadata"] as? JsonObject)?.stringOrNull("thread_key"),
        )
    }

    /** Create-on-first-turn, carrying the thread key so a reopened chat
     *  still finds the photos shared in it. Returns the new id. */
    suspend fun createAssistantConversation(
        title: String,
        messages: List<com.jyt.partner.assistant.ChatMessage>,
        threadKey: String,
    ): String {
        val body = kotlinx.serialization.json.buildJsonObject {
            put("title", JsonPrimitive(title))
            put("messages", kotlinx.serialization.json.JsonArray(messages.map { it.toJson() }))
            put("metadata", kotlinx.serialization.json.buildJsonObject { put("thread_key", JsonPrimitive(threadKey)) })
        }.toString()
        val request = baseRequest("partners/assistant/conversations")
            .post(body.toRequestBody("application/json".toMediaType())).build()
        val conv = jsonObjectOf(execute(request))["conversation"] as? JsonObject
        return conv?.stringOrNull("id") ?: throw PartnerException.InvalidResponse
    }

    suspend fun updateAssistantConversation(id: String, messages: List<com.jyt.partner.assistant.ChatMessage>) {
        val body = kotlinx.serialization.json.buildJsonObject {
            put("messages", kotlinx.serialization.json.JsonArray(messages.map { it.toJson() }))
        }.toString()
        val request = baseRequest("partners/assistant/conversations/$id")
            .patch(body.toRequestBody("application/json".toMediaType())).build()
        execute(request)
    }

    suspend fun deleteAssistantConversation(id: String) {
        execute(baseRequest("partners/assistant/conversations/$id").delete().build())
    }

    private fun jsonObjectOf(data: ByteArray): JsonObject =
        runCatching { Json.parseToJsonElement(String(data)).jsonObject }.getOrNull()
            ?: throw PartnerException.InvalidResponse

    private fun JsonObject.stringOrNull(key: String): String? =
        (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

    // ── Plumbing ────────────────────────────────────────────────────────

    /** Build a request URL from "path" or "path?query" against the
     *  configured backend — path and query are separated explicitly so the
     *  query's `?` is never mangled. */
    private fun url(path: String): String {
        val base = (baseUrlOverride ?: BuildConfig.BACKEND_URL).trimEnd('/')
        return if (path.contains('?')) {
            val parts = path.split('?', limit = 2)
            "$base/${parts[0]}?${parts[1]}"
        } else {
            "$base/$path"
        }
    }

    private fun urlEncode(value: String): String =
        java.net.URLEncoder.encode(value, "UTF-8")

    /** "12" for 12.0, "12.5" otherwise — query values, never locale-formatted. */
    private fun plainNumber(value: Double): String =
        if (value == value.toLong().toDouble()) value.toLong().toString() else value.toString()

    private fun baseRequest(path: String): Request.Builder {
        val builder = Request.Builder().url(url(path))
        tokens.load(context)?.let {
            builder.header("Authorization", "Bearer $it")
        }
        return builder
    }

    /** One round trip — status and body, no error mapping. */
    private suspend fun send(request: Request, http: OkHttpClient = client): Pair<Int, ByteArray> =
        withContext(Dispatchers.IO) {
            http.newCall(request).execute().use { response ->
                response.code to (response.body?.bytes() ?: ByteArray(0))
            }
        }

    /**
     * Runs [request]. A 401 on an authenticated call refreshes the token
     * once and retries the call once; if the session can't be recovered,
     * [sessionExpired] fires and [PartnerException.SessionExpired] is thrown.
     * The login endpoints pass [retryOn401] = false: a 401 there is a wrong
     * password, not an expired session.
     */
    private suspend fun execute(
        request: Request,
        retryOn401: Boolean = true,
        http: OkHttpClient = client,
    ): ByteArray {
        val (status, data) = send(request, http)
        if (status in 200..299) return data

        val sentToken = request.header("Authorization")?.removePrefix("Bearer ")
        if (status != 401 || !retryOn401 || sentToken.isNullOrBlank()) {
            throw httpError(status, String(data))
        }

        val token = when (val recovery = recoverFrom401(sentToken)) {
            is Recovery.Retry -> recovery.token
            Recovery.Expired -> {
                _sessionExpired.tryEmit(Unit)
                throw PartnerException.SessionExpired
            }
            Recovery.Unavailable -> throw httpError(status, String(data))
        }

        val (retryStatus, retryData) = send(
            request.newBuilder().header("Authorization", "Bearer $token").build(),
            http,
        )
        if (retryStatus in 200..299) return retryData
        if (retryStatus == 401) {
            _sessionExpired.tryEmit(Unit)
            throw PartnerException.SessionExpired
        }
        throw httpError(retryStatus, String(retryData))
    }

    /** The server's own words — `message`, else `error` — or nothing, in
     *  which case PartnerException.Http falls back to a short generic line.
     *  Never the raw body: a JSON dump or an HTML gateway page is not a
     *  message a partner can act on. */
    private fun httpError(status: Int, body: String): PartnerException {
        val message = runCatching {
            val obj = Json.parseToJsonElement(body).jsonObject
            listOf("message", "error").firstNotNullOfOrNull { key ->
                (obj[key] as? JsonPrimitive)
                    ?.takeIf { it.isString }
                    ?.content
                    ?.trim()
                    ?.takeIf { it.isNotEmpty() }
            }
        }.getOrNull()
        return PartnerException.Http(status, message ?: "")
    }

    private suspend inline fun <reified T> decodeBody(data: ByteArray): T {
        return try {
            json.decodeFromString<T>(String(data))
        } catch (e: kotlinx.serialization.SerializationException) {
            Log.w("PartnerApi", "decode failed: ${e.message?.take(160)}")
            throw PartnerException.InvalidResponse
        } catch (e: IllegalArgumentException) {
            throw PartnerException.InvalidResponse
        }
    }

    private suspend inline fun <reified T> get(path: String): T {
        val data = execute(baseRequest(path).get().build())
        return decodeBody<T>(data)
    }

    private suspend fun post(path: String, body: String? = null) {
        val request = baseRequest(path)
            .post((body ?: "{}").toRequestBody("application/json".toMediaType())).build()
        execute(request)
    }

    /** POST that decodes the response body into [T] — [post] discards it. */
    private suspend inline fun <reified T> postDecoding(path: String, body: String? = null): T {
        val request = baseRequest(path)
            .post((body ?: "{}").toRequestBody("application/json".toMediaType())).build()
        return decodeBody<T>(execute(request))
    }

    /** POST returning the parsed top-level JSON object (login). */
    private suspend fun postObject(
        path: String,
        body: String,
        retryOn401: Boolean = true,
    ): Map<String, Any?> {
        val request = baseRequest(path)
            .post(body.toRequestBody("application/json".toMediaType())).build()
        val data = execute(request, retryOn401)
        val element = runCatching { Json.parseToJsonElement(String(data)) }.getOrNull()
        val obj = element as? JsonObject ?: return emptyMap()
        return obj.mapValues { (_, v) ->
            when (v) {
                is JsonPrimitive -> when {
                    v.isString -> v.content
                    v.booleanOrNull != null -> v.booleanOrNull
                    v.doubleOrNull != null -> v.doubleOrNull
                    else -> null
                }
                else -> null
            }
        }
    }

    companion object {
        /** The foreground refresh runs once the token is older than this. */
        const val REFRESH_INTERVAL_MILLIS: Long = 6 * 60 * 60 * 1000L

        @Volatile
        private var instance: PartnerApi? = null

        fun get(context: Context): PartnerApi =
            instance ?: synchronized(this) {
                instance ?: PartnerApi(context.applicationContext).also { instance = it }
            }

        /** The integration-test entry point: a client against an explicit
         *  base URL with an in-memory token store — no Android framework. */
        internal fun forTesting(
            baseUrl: String,
            tokens: TokenAccess,
        ): PartnerApi = PartnerApi(context = null, baseUrlOverride = baseUrl, tokens = tokens)
    }
}
