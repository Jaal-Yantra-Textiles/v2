package com.jyt.partner

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.api.TwoStepMethod
import com.jyt.partner.api.TwoStepSetup
import com.jyt.partner.api.TwoStepStart
import com.jyt.partner.api.TwoStepStatus
import com.jyt.partner.models.PartnerException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Settings → Two-step sign-in: turning it on and off for the person signed in.
 *
 * A view-model, not `remember` state, for one reason: the recovery codes are
 * shown ONCE, and turning the phone must not lose them. Everything here lives
 * in memory only and goes when the screen is left. Nothing is saved to disk
 * and nothing is logged (the key, the codes and the token are all secrets).
 */
class TwoStepSetupViewModel(application: Application) : AndroidViewModel(application) {

    /** Which part of the screen is showing. */
    sealed interface Stage {
        /** On / off / not available, with the buttons that fit. */
        data object Status : Stage

        /** The key is made: add it to the authenticator app, type the first code. */
        class Setup(val start: TwoStepStart) : Stage

        /** Recovery codes, this once. [justTurnedOn] is false for "new codes". */
        class Codes(val codes: List<String>, val justTurnedOn: Boolean) : Stage {
            // Never print the codes.
            override fun toString(): String = "Codes(count=${codes.size})"
        }

        /** Asking for a current code before turning it off. */
        data object TurnOff : Stage

        /** Asking for a current code before making new recovery codes. */
        data object NewCodes : Stage
    }

    data class State(
        val loading: Boolean = true,
        /** Null until the first answer; stays null when it could not be read. */
        val status: TwoStepStatus? = null,
        val loadError: String? = null,
        val stage: Stage = Stage.Status,
        /** A request is running: buttons wait. */
        val busy: Boolean = false,
        /** Shown inside the current stage, in red. */
        val error: String? = null,
        /** A short passing line ("Two-step sign-in is on."). */
        val notice: String? = null,
    )

    private val api = PartnerApi.get(application)
    private val _state = MutableStateFlow(State())
    val state: StateFlow<State> = _state.asStateFlow()

    init {
        load()
    }

    /** Security state: asked again every time the screen opens. */
    fun load() {
        _state.update { it.copy(loading = it.status == null, loadError = null) }
        viewModelScope.launch { refreshStatus() }
    }

    private suspend fun refreshStatus() {
        try {
            val status = api.twoStepStatus()
            _state.update { it.copy(loading = false, status = status, loadError = null) }
        } catch (e: Exception) {
            _state.update {
                it.copy(loading = false, loadError = serverMessage(e) ?: TwoStepSetup.LOAD_FAILED)
            }
        }
    }

    /** "Turn on": have the server make a key. [label] is what the
     *  authenticator app shows beside the code. */
    fun turnOn(label: String) {
        val status = _state.value.status ?: return
        if (_state.value.busy) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                val start = api.startTwoStep(label, status.pendingFactorId)
                _state.update { it.copy(busy = false, stage = Stage.Setup(start)) }
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = TwoStepSetup.startError(serverMessage(e))) }
            }
            // A cleared or new half-finished set-up changes what the server holds.
            refreshStatus()
        }
    }

    /** The first code from the app. A wrong one stays on this step. */
    fun confirm(code: String) {
        val setup = _state.value.stage as? Stage.Setup ?: return
        if (_state.value.busy) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                // Stores the new sign-in token before it returns.
                val codes = api.confirmTwoStep(setup.start.factorId, code)
                _state.update { it.copy(busy = false, stage = Stage.Codes(codes, justTurnedOn = true)) }
                refreshStatus()
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = TwoStepSetup.confirmError(serverMessage(e))) }
            }
        }
    }

    /** Left the set-up before it was turned on: nothing changed. */
    fun cancelSetup() {
        if (_state.value.busy) return
        _state.update { it.copy(stage = Stage.Status, error = null) }
    }

    /** "Get new recovery codes": the server wants a current code first. */
    fun askNewCodes() {
        if (_state.value.busy) return
        _state.update { it.copy(stage = Stage.NewCodes, error = null) }
    }

    fun cancelNewCodes() {
        if (_state.value.busy) return
        _state.update { it.copy(stage = Stage.Status, error = null) }
    }

    /**
     * Make new recovery codes with a current code. A wrong one stays on this
     * step. The code is sent once and not kept: each code works one time, so
     * it is never reused for anything else.
     */
    fun newRecoveryCodes(method: TwoStepMethod, code: String) {
        if (_state.value.stage != Stage.NewCodes) return
        if (_state.value.busy) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                val codes = api.newTwoStepRecoveryCodes(method, code)
                _state.update { it.copy(busy = false, stage = Stage.Codes(codes, justTurnedOn = false)) }
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = TwoStepSetup.newCodesError(serverMessage(e))) }
            }
        }
    }

    /** "Done" on the recovery codes: they are dropped from memory here. */
    fun codesSaved() {
        val codes = _state.value.stage as? Stage.Codes ?: return
        _state.update {
            it.copy(
                stage = Stage.Status,
                error = null,
                notice = if (codes.justTurnedOn) "Two-step sign-in is on." else null,
            )
        }
    }

    fun askTurnOff() {
        if (_state.value.busy) return
        _state.update { it.copy(stage = Stage.TurnOff, error = null) }
    }

    fun cancelTurnOff() {
        if (_state.value.busy) return
        _state.update { it.copy(stage = Stage.Status, error = null) }
    }

    /** Turn it off with a current code. A wrong one stays on this step. */
    fun turnOff(method: TwoStepMethod, code: String) {
        val factorId = _state.value.status?.enabledFactorId ?: return
        if (_state.value.busy) return
        _state.update { it.copy(busy = true, error = null) }
        viewModelScope.launch {
            try {
                api.turnOffTwoStep(factorId, method, code)
                // The server accepted the code, so it is off even if the
                // read-back below cannot reach it.
                _state.update {
                    it.copy(
                        busy = false,
                        stage = Stage.Status,
                        status = it.status?.copy(status = "off", enabledFactorId = null),
                        notice = "Two-step sign-in is off.",
                    )
                }
                refreshStatus()
            } catch (e: Exception) {
                _state.update { it.copy(busy = false, error = TwoStepSetup.turnOffError(serverMessage(e))) }
            }
        }
    }

    fun clearError() = _state.update { it.copy(error = null) }

    fun noticeShown() = _state.update { it.copy(notice = null) }

    /** The server's own words, when it sent any. Never `e.message`: for a 401
     *  that is the sign-in screen's "Invalid email or password". */
    private fun serverMessage(e: Exception): String? =
        (e as? PartnerException.Http)?.serverMessage?.takeIf { it.isNotBlank() }
}
