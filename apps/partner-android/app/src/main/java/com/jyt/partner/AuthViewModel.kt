package com.jyt.partner

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.api.TwoStep
import com.jyt.partner.api.TwoStepMethod
import com.jyt.partner.api.TwoStepPending
import com.jyt.partner.push.PushManager
import com.jyt.partner.models.PartnerException
import com.jyt.partner.models.PartnerMe
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Holds the partner session — the AuthStore counterpart: restores on cold
 * start from the stored token by asking /partners/me, exposes login/logout.
 *
 * A restore failure is NOT always "the token is stale": the backend being
 * unreachable (offline, flaky data) must not wipe the session — only a
 * 401 does. Anything else parks in [State.RestoreFailed] with the token
 * kept, so a Retry re-runs the restore instead of forcing a sign-in.
 *
 * Keep-alive: the restore refreshes the token before /partners/me, the app
 * refreshes again on returning to the foreground once the token is 6 h old,
 * and any call whose 401 the refresh can't fix ends the session here
 * (PartnerApi.sessionExpired) with a "session expired" note on Login.
 */
class AuthViewModel : ViewModel() {

    sealed interface State {
        data object Restoring : State
        data object SignedOut : State
        data object RestoreFailed : State
        data class SignedIn(val me: PartnerMe) : State
    }

    private val _state = MutableStateFlow<State>(State.Restoring)
    val state: StateFlow<State> = _state

    /** The last error a login attempt produced — surfaced by the login form. */
    val loginError = MutableStateFlow<String?>(null)

    /** A sign-in request is in flight — the form shows a spinner and
     *  ignores further taps so a slow network can't fire it twice. */
    val signingIn = MutableStateFlow(false)

    /** Two-step sign-in: the password (or PIN) was right and a code is owed.
     *  NOT signed in. Held in memory only; the token inside is never stored. */
    val twoStep = MutableStateFlow<TwoStepPending?>(null)

    /** The last error a code check produced, shown on the code step. */
    val twoStepError = MutableStateFlow<String?>(null)

    init {
        viewModelScope.launch {
            PartnerApi.get(appContext).sessionExpired.collect { endExpiredSession() }
        }
        viewModelScope.launch { restore() }
    }

    private suspend fun restore() {
        val api = PartnerApi.get(appContext)
        if (TokenStore.loadToken(appContext) == null) {
            _state.value = State.SignedOut
            return
        }
        // Refresh first: a stored token is often past its one-day life. A
        // refusal ends the session; a network/5xx failure keeps the old token
        // and carries on to /me exactly as before.
        if (api.refreshToken() == PartnerApi.RefreshOutcome.REJECTED) {
            endExpiredSession()
            return
        }
        try {
            _state.value = State.SignedIn(api.me())
        } catch (e: PartnerException.SessionExpired) {
            endExpiredSession()
        } catch (e: PartnerException.Http) {
            if (e.status == 401) {
                // A stored token /partners/me no longer accepts is as good as none.
                TokenStore.clearToken(appContext)
                _state.value = State.SignedOut
            } else {
                _state.value = State.RestoreFailed
            }
        } catch (e: Exception) {
            // Network down / server unreachable — keep the token, let the
            // user retry rather than silently wiping the session.
            _state.value = State.RestoreFailed
        }
    }

    /** The app came to the foreground — refresh the token if it is 6 h old.
     *  Only a refusal signs out; a failed attempt waits for the next one. */
    fun onForeground() {
        if (_state.value !is State.SignedIn) return
        val api = PartnerApi.get(appContext)
        if (!api.refreshDue()) return
        viewModelScope.launch {
            if (api.refreshToken() == PartnerApi.RefreshOutcome.REJECTED) {
                endExpiredSession()
            }
        }
    }

    /** The server won't renew the session: drop the token and land on Login
     *  with a note saying why. Idempotent — several failing calls may report it. */
    private fun endExpiredSession() {
        if (_state.value == State.SignedOut) return
        TokenStore.clearToken(appContext)
        loginError.value = SESSION_EXPIRED_MESSAGE
        _state.value = State.SignedOut
    }

    /** Re-runs the session restore after a transient failure. */
    fun retryRestore() {
        _state.value = State.Restoring
        viewModelScope.launch { restore() }
    }

    fun login(context: Context, email: String, password: String) {
        if (signingIn.value) return
        signingIn.value = true
        viewModelScope.launch {
            loginError.value = null
            val api = PartnerApi.get(context)
            try {
                val outcome = api.login(email.trim(), password)
                if (outcome.verificationRequired) {
                    loginError.value =
                        "Your email isn't verified yet. Check your inbox for the verification code, then sign in again."
                    return@launch
                }
                if (outcome.twoStep != null) {
                    askForCode(outcome.twoStep)
                    return@launch
                }
                _state.value = State.SignedIn(api.me())
            } catch (e: Exception) {
                loginError.value = e.message ?: "Sign in failed."
            } finally {
                signingIn.value = false
            }
        }
    }

    private fun askForCode(pending: TwoStepPending) {
        twoStepError.value = null
        twoStep.value = pending
    }

    /** The second step: check the code. Signed in only when the server says so. */
    fun verifyTwoStep(context: Context, method: TwoStepMethod, code: String) {
        val pending = twoStep.value ?: return
        if (signingIn.value || !TwoStep.isCodeReady(method, code)) return
        signingIn.value = true
        viewModelScope.launch {
            twoStepError.value = null
            val api = PartnerApi.get(context)
            try {
                api.verifyTwoStep(pending, method, code)
            } catch (e: Exception) {
                val http = e as? PartnerException.Http
                when (TwoStep.verifyFailure(http?.status, http?.serverMessage.orEmpty())) {
                    // The challenge is spent: only the password opens a new one.
                    TwoStep.VerifyFailure.START_AGAIN -> {
                        twoStep.value = null
                        loginError.value = TwoStep.START_AGAIN_MESSAGE
                    }
                    TwoStep.VerifyFailure.WRONG_CODE -> twoStepError.value = TwoStep.wrongCodeMessage(method)
                    TwoStep.VerifyFailure.LOCKED -> twoStepError.value = TwoStep.lockedMessage(http?.serverMessage)
                    TwoStep.VerifyFailure.FAILED -> twoStepError.value = TwoStep.FAILED_MESSAGE
                }
                signingIn.value = false
                return@launch
            }
            // The code was right and the session is stored. A failing /me from
            // here is a network matter, not a sign-in one.
            twoStep.value = null
            try {
                _state.value = State.SignedIn(api.me())
            } catch (e: Exception) {
                _state.value = State.RestoreFailed
            } finally {
                signingIn.value = false
            }
        }
    }

    /** Back to the password step: drops the half-finished sign-in. */
    fun cancelTwoStep() {
        twoStep.value = null
        twoStepError.value = null
    }

    /** Re-read /partners/me (#2717): the essentials step changes the
     *  workspace type, which decides the tabs. A failure keeps the old one. */
    fun refreshMe() {
        if (_state.value !is State.SignedIn) return
        viewModelScope.launch {
            runCatching { PartnerApi.get(appContext).me() }
                .onSuccess { _state.value = State.SignedIn(it) }
        }
    }

    /** #2717 — a new account is waiting on its emailed verification link. */
    val awaitingVerificationFor = MutableStateFlow<String?>(null)

    /** Create a partner account (#2717). On success either signs in, or
     *  parks on "check your email" when verification is on. */
    fun signUp(
        context: Context,
        email: String,
        password: String,
        businessName: String,
        firstName: String,
        lastName: String,
        handle: String? = null,
    ) {
        if (signingIn.value) return
        signingIn.value = true
        viewModelScope.launch {
            loginError.value = null
            val api = PartnerApi.get(context)
            try {
                val outcome = api.signUp(
                    email = email.trim(),
                    password = password,
                    businessName = businessName.trim(),
                    firstName = firstName.trim().ifEmpty { null },
                    lastName = lastName.trim().ifEmpty { null },
                    handle = handle,
                )
                if (outcome.verificationRequired) {
                    awaitingVerificationFor.value = email.trim()
                } else {
                    _state.value = State.SignedIn(api.me())
                }
            } catch (e: PartnerException.Http) {
                loginError.value = when {
                    e.status == 401 -> "That email already has an account with a different password. Log in instead."
                    else -> e.message ?: "Sign up failed."
                }
            } catch (e: Exception) {
                loginError.value = e.message ?: "Sign up failed."
            } finally {
                signingIn.value = false
            }
        }
    }

    /** Resend the verification email. [onDone] gets a line to show. */
    fun resendVerification(context: Context, email: String, password: String, onDone: (String) -> Unit) {
        viewModelScope.launch {
            val message = try {
                if (PartnerApi.get(context).resendVerification(email.trim(), password)) {
                    "Sent again. Check your inbox and spam folder."
                } else {
                    "Your email is already verified. Sign in."
                }
            } catch (e: Exception) {
                e.message ?: "Could not resend. Try again in a minute."
            }
            onDone(message)
        }
    }

    /** Phone number + PIN (#2320). */
    fun loginWithPhone(context: Context, phone: String, pin: String) {
        if (signingIn.value) return
        signingIn.value = true
        viewModelScope.launch {
            loginError.value = null
            val api = PartnerApi.get(context)
            try {
                val pending = api.loginWithPhone(phone.trim(), pin)
                if (pending != null) {
                    askForCode(pending)
                    return@launch
                }
                _state.value = State.SignedIn(api.me())
            } catch (e: PartnerException.Http) {
                loginError.value = when {
                    e.status != 401 -> e.message ?: "Sign in failed."
                    e.serverMessage.contains("Too many wrong PINs") ->
                        "Too many wrong PINs. Wait 15 minutes, or sign in with your email."
                    else -> "Wrong phone number or PIN."
                }
            } catch (e: Exception) {
                loginError.value = e.message ?: "Sign in failed."
            } finally {
                signingIn.value = false
            }
        }
    }

    fun logout(context: Context) {
        // The screen leaves at once; the session is cleared only AFTER the
        // device is unregistered. Clearing it first sent the DELETE with no
        // token — a 401 — so a signed-out phone kept getting this partner's
        // pushes (seen in prod logs, 2026-11-27). Capped so a dead network
        // can't hold sign-out open.
        _state.value = State.SignedOut
        val app = context.applicationContext
        val signedOutToken = TokenStore.loadToken(app)
        viewModelScope.launch {
            withTimeoutOrNull(UNREGISTER_TIMEOUT_MS) { PushManager.unregisterCurrentDevice(app) }
            // Signed straight back in meanwhile? Then the stored token is the
            // NEW session's — leave it.
            if (TokenStore.loadToken(app) == signedOutToken) PartnerApi.get(app).logout()
        }
    }

    private companion object {
        const val SESSION_EXPIRED_MESSAGE = "Your session expired, please sign in again."
        const val UNREGISTER_TIMEOUT_MS = 5_000L
    }

    private val appContext: Context
        get() = JytPartnerApp.instance ?: throw IllegalStateException(
            "Application context unavailable"
        )
}
