package com.jyt.partner.api

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull

/** The ways a second step can be done. [wire] is what the server reads. */
enum class TwoStepMethod(val wire: String) {
    TOTP("totp"),
    RECOVERY_CODE("recovery_code"),
}

/**
 * The first step passed and a code is owed. [interimToken] only lets the code
 * be checked: it is held in memory by the sign-in screen and never stored.
 */
data class TwoStepPending(
    val challengeId: String,
    val methods: List<TwoStepMethod>,
    val interimToken: String,
) {
    // Never print the token (crash logs, debug output).
    override fun toString(): String = "TwoStepPending(challengeId=$challengeId, methods=$methods)"
}

/**
 * Two-step sign-in (authenticator-app codes): the rules the screens share.
 * Pure, so they are tested on the JVM with no server. The twin of partner
 * web's `lib/two-step.ts`: keep the two in step.
 */
object TwoStep {

    /** Sent on sign-in requests: "this build can ask for the code". */
    const val CAPABLE_HEADER = "x-jyt-two-step"

    /** What a sign-in answer from the server actually means. */
    sealed interface Outcome {
        /** Fully signed in: store this token. */
        data class SignedIn(val token: String) : Outcome

        /** The email is not verified yet (sign-in is gated on it). */
        data object VerifyEmail : Outcome

        /** First step passed; the token inside is only good for checking the code. */
        data class CodeOwed(val pending: TwoStepPending) : Outcome

        /** Nothing usable came back. */
        data object Unusable : Outcome
    }

    /**
     * The trap: for an account with two-step sign-in on, a correct password is
     * answered with HTTP 200 AND a token. That token belongs to nobody yet; it
     * only lets the code be checked. Treating "there is a token" as "signed in"
     * stores a session every screen then refuses. So the second step is looked
     * for BEFORE the token, and a half answer is never read as signed in.
     */
    fun signInOutcome(body: JsonObject?): Outcome {
        if (body == null) return Outcome.Unusable
        val token = body.string("token") ?: body.string("access_token")

        if (body.bool("verification_required")) return Outcome.VerifyEmail

        if (body.bool("mfa_required")) {
            val challenge = body["mfa_challenge"] as? JsonObject
            val id = challenge?.string("id")
            val methods = (challenge?.get("methods") as? JsonArray).orEmpty()
                .mapNotNull { m -> (m as? JsonPrimitive)?.takeIf { it.isString }?.content }
                .mapNotNull { wire -> TwoStepMethod.entries.firstOrNull { it.wire == wire } }
                .distinct()
            if (token == null || id == null || methods.isEmpty()) return Outcome.Unusable
            return Outcome.CodeOwed(TwoStepPending(id, methods, token))
        }
        return token?.let { Outcome.SignedIn(it) } ?: Outcome.Unusable
    }

    /** Is this code complete enough to send? Six digits, or any recovery code. */
    fun isCodeReady(method: TwoStepMethod, code: String): Boolean {
        val c = code.trim()
        return when (method) {
            TwoStepMethod.TOTP -> c.length == 6 && c.all { it in '0'..'9' }
            TwoStepMethod.RECOVERY_CODE -> c.length >= 8
        }
    }

    /** What a refused code check means for the screen. */
    enum class VerifyFailure {
        /** The challenge is spent (five minutes, five tries): password again. */
        START_AGAIN,

        /** The code was wrong: try another. */
        WRONG_CODE,

        /** Something else (network, server): try the same step again. */
        FAILED,

        /** #3016 — too many wrong codes for this person: the server locks the
         *  second step for a while. Its own words are shown as they are
         *  ([lockedMessage]); signing in again would not help until then. */
        LOCKED,
    }

    private val spent = Regex("expired|too many|not found|already been completed", RegexOption.IGNORE_CASE)
    private val wrong = Regex("invalid|not allowed|already used", RegexOption.IGNORE_CASE)

    /** [status] is null when no HTTP answer came back at all. */
    // Before "too many": the per-person lockout reads "Too many failed MFA
    // attempts. Try again later." (Medusa 2.24); a spent challenge does not.
    private val locked = Regex("try again later", RegexOption.IGNORE_CASE)

    fun verifyFailure(status: Int?, serverMessage: String): VerifyFailure = when {
        status == 429 || locked.containsMatchIn(serverMessage) -> VerifyFailure.LOCKED
        status == 401 || spent.containsMatchIn(serverMessage) -> VerifyFailure.START_AGAIN
        status != null && wrong.containsMatchIn(serverMessage) -> VerifyFailure.WRONG_CODE
        else -> VerifyFailure.FAILED
    }

    const val START_AGAIN_MESSAGE = "That took too long, or there were too many wrong codes. Sign in again."
    /** A code from the app is accepted once, so a reused one is refused too. */
    const val WRONG_CODE_MESSAGE = "That code did not match. Wait for the next code from your app and try again."
    /** "Recovery code is invalid or already used": each one works once. */
    const val WRONG_RECOVERY_CODE_MESSAGE = "That recovery code is wrong or was already used. Each code works once."
    const val LOCKED_FALLBACK = "Too many tries. Wait a few minutes, then try again."

    fun wrongCodeMessage(method: TwoStepMethod): String =
        if (method == TwoStepMethod.RECOVERY_CODE) WRONG_RECOVERY_CODE_MESSAGE else WRONG_CODE_MESSAGE

    fun lockedMessage(serverMessage: String?): String = serverMessage?.trim().orEmpty().ifEmpty { LOCKED_FALLBACK }
    const val FAILED_MESSAGE = "Could not check the code. Please try again."

    private fun JsonObject.string(key: String): String? =
        (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content?.takeIf { it.isNotEmpty() }

    private fun JsonObject.bool(key: String): Boolean =
        (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
}
