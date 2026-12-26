package com.jyt.partner.api

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** `GET /partners/me/two-step`: is two-step sign-in available, and is it on. */
@Serializable
data class TwoStepStatus(
    /** False when the server has no key to store authenticator secrets with. */
    val available: Boolean = false,
    /** "on" | "setting_up" | "off" */
    val status: String = "off",
    @SerialName("enabled_factor_id") val enabledFactorId: String? = null,
    @SerialName("pending_factor_id") val pendingFactorId: String? = null,
)

@Serializable
internal data class TwoStepStatusResponse(@SerialName("two_step") val twoStep: TwoStepStatus)

/**
 * A set-up that has begun: the key the authenticator app needs. Held in
 * memory only while the set-up screen is open, never stored.
 */
class TwoStepStart(
    val factorId: String,
    /** The key to type by hand. */
    val secret: String,
    /** The same key as an address an authenticator app opens. */
    val otpauthUrl: String,
) {
    // Never print the key (crash logs, debug output).
    override fun toString(): String = "TwoStepStart(factorId=$factorId)"
}

/**
 * Turning two-step sign-in on and off: the rules the set-up screen follows.
 * Pure, so they are tested on the JVM with no server. The twin of partner
 * web's Settings → Security screen: keep the two in step.
 */
object TwoStepSetup {

    /** What the authenticator app shows as the account's owner. */
    const val ISSUER = "JYT Partner"

    /** What the status screen offers. */
    enum class View {
        /** The server cannot do two-step sign-in yet: say so, no button. */
        UNAVAILABLE,

        /** Not on (a half-finished set-up counts as not on): offer "Turn on". */
        OFF,

        /** On: offer new recovery codes and "Turn off". */
        ON,
    }

    /**
     * "On" wins over "not available": someone who already has it on must
     * still be able to turn it off if the server later loses its key.
     */
    fun view(status: TwoStepStatus): View = when {
        status.status == "on" && !status.enabledFactorId.isNullOrEmpty() -> View.ON
        !status.available -> View.UNAVAILABLE
        else -> View.OFF
    }

    /** The name beside the code in the authenticator app: the person's email,
     *  as the website sends, else the app's name. */
    fun label(email: String?): String = email?.trim().orEmpty().ifEmpty { ISSUER }

    /** The key in groups of four, the way authenticator apps show it. */
    fun groupSecret(secret: String): String =
        secret.filterNot(Char::isWhitespace).chunked(4).joinToString(" ")

    /** Recovery codes as copied: one per line. */
    fun codesText(codes: List<String>): String = codes.joinToString("\n")

    private val wrongCode = Regex("invalid|already used", RegexOption.IGNORE_CASE)
    private val wrongOrMissingCode = Regex("invalid|required|already used", RegexOption.IGNORE_CASE)

    const val LOAD_FAILED = "Could not check two-step sign-in. Please try again."
    const val START_FAILED = "Could not start the set-up. Please try again."
    const val CONFIRM_WRONG = "That code did not match. Wait for a new code and try again."
    const val CONFIRM_FAILED = "Could not turn it on. Please try again."
    const val TURN_OFF_WRONG = "That code did not match."
    const val TURN_OFF_FAILED = "That did not work. Please try again."
    const val NEW_CODES_WRONG = "That code did not match."
    const val NEW_CODES_FAILED = "Could not make new codes. Please try again."

    /*
     * What to say when the server refused. A wrong code gets our own plain
     * line; anything else the server put into words is shown as it is; with
     * no words from the server (network down, odd answer) the fallback.
     * `serverMessage` is null or empty when the server said nothing.
     */

    fun startError(serverMessage: String?): String = serverMessage.orFallback(START_FAILED)

    fun confirmError(serverMessage: String?): String =
        if (serverMessage != null && wrongCode.containsMatchIn(serverMessage)) CONFIRM_WRONG
        else serverMessage.orFallback(CONFIRM_FAILED)

    fun turnOffError(serverMessage: String?): String =
        if (serverMessage != null && wrongOrMissingCode.containsMatchIn(serverMessage)) TURN_OFF_WRONG
        else serverMessage.orFallback(TURN_OFF_FAILED)

    /** New recovery codes need a current code too (Medusa 2.24), so a wrong
     *  one reads the same as it does when turning off. */
    fun newCodesError(serverMessage: String?): String =
        if (serverMessage != null && wrongOrMissingCode.containsMatchIn(serverMessage)) NEW_CODES_WRONG
        else serverMessage.orFallback(NEW_CODES_FAILED)

    private fun String?.orFallback(fallback: String): String = this?.trim().orEmpty().ifEmpty { fallback }
}
