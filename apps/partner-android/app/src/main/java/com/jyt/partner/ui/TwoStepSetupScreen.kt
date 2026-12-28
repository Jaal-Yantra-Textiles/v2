package com.jyt.partner.ui

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PersistableBundle
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.jyt.partner.AuthViewModel
import com.jyt.partner.TwoStepSetupViewModel
import com.jyt.partner.TwoStepSetupViewModel.Stage
import com.jyt.partner.api.TwoStep
import com.jyt.partner.api.TwoStepMethod
import com.jyt.partner.api.TwoStepSetup
import com.jyt.partner.api.TwoStepStart
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.launch

/**
 * Settings → Two-step sign-in, the same as the web portal's Settings →
 * Security. With it on, signing in takes the password AND a 6-digit code from
 * an authenticator app. It belongs to the person, not the partner.
 *
 * The authenticator app is usually on this same phone, so the first way is
 * the button that hands the key to it. A QR code is there too, for an
 * authenticator on another phone or tablet; or the key is copied and typed in.
 * The set-up and recovery-code steps block screenshots (FLAG_SECURE).
 *
 * The key and the recovery codes are secrets: they live in the view-model's
 * memory only, and are never logged.
 */
@Composable
fun TwoStepSetupScreen(
    auth: AuthViewModel,
    onBack: () -> Unit,
    vm: TwoStepSetupViewModel = viewModel(),
) {
    val state by vm.state.collectAsState()
    val authState by auth.state.collectAsState()
    val email = (authState as? AuthViewModel.State.SignedIn)?.me?.admin?.email
    val snackbar = remember { SnackbarHostState() }
    val stage = state.stage

    // Recovery codes are shown once: the screen is left only through "Done".
    // From the other steps, back returns to the status first.
    val leave: () -> Unit = {
        when (stage) {
            is Stage.Codes -> Unit
            is Stage.Setup -> vm.cancelSetup()
            Stage.TurnOff -> vm.cancelTurnOff()
            Stage.NewCodes -> vm.cancelNewCodes()
            Stage.Status -> onBack()
        }
    }
    BackHandler(enabled = stage != Stage.Status) { leave() }
    // The key and the recovery codes never land in a screenshot, a screen
    // recording or the recent-apps preview (#3016).
    SecureWindow(enabled = stage is Stage.Setup || stage is Stage.Codes)

    LaunchedEffect(state.notice) {
        state.notice?.let {
            // Cleared after it has shown: clearing first would restart this
            // effect and cancel the message.
            snackbar.showSnackbar(it)
            vm.noticeShown()
        }
    }

    Scaffold(
        topBar = {
            JytTopBar(
                title = { Text("Two-step sign-in") },
                navigationIcon = {
                    if (stage !is Stage.Codes) {
                        IconButton(onClick = leave) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding).imePadding()) {
            val status = state.status
            when {
                state.loading -> DetailSkeleton(sections = 2)
                status == null -> ErrorState(
                    title = "Could not check two-step sign-in.",
                    message = state.loadError ?: TwoStepSetup.LOAD_FAILED,
                ) { vm.load() }
                else -> Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    when (stage) {
                        Stage.Status -> StatusStage(
                            view = TwoStepSetup.view(status),
                            busy = state.busy,
                            error = state.error,
                            onTurnOn = { vm.turnOn(TwoStepSetup.label(email)) },
                            onTurnOff = vm::askTurnOff,
                            onNewCodes = vm::askNewCodes,
                        )
                        is Stage.Setup -> SetupStage(
                            start = stage.start,
                            busy = state.busy,
                            error = state.error,
                            snackbar = snackbar,
                            onConfirm = vm::confirm,
                            onCancel = vm::cancelSetup,
                        )
                        is Stage.Codes -> CodesStage(
                            codes = stage.codes,
                            justTurnedOn = stage.justTurnedOn,
                            snackbar = snackbar,
                            onDone = vm::codesSaved,
                        )
                        Stage.TurnOff -> CodeStage(
                            title = "Turn off two-step sign-in",
                            appBody = "Type the current 6-digit code from your authenticator app. " +
                                "After this, your password alone signs you in.",
                            recoveryBody = "Type one of your recovery codes. After this, your password alone signs you in.",
                            confirmLabel = "Turn off",
                            danger = true,
                            tag = "two-step-off",
                            busy = state.busy,
                            error = state.error,
                            onClearError = vm::clearError,
                            onSubmit = vm::turnOff,
                            onCancel = vm::cancelTurnOff,
                        )
                        // The server asks for a current code before it replaces
                        // the recovery codes (Medusa 2.24), so this collects one
                        // rather than a yes/no.
                        Stage.NewCodes -> CodeStage(
                            title = "Get new recovery codes?",
                            appBody = "Type the current 6-digit code from your authenticator app. " +
                                "Your old recovery codes stop working straight away.",
                            recoveryBody = "Type one of your recovery codes. " +
                                "Your old recovery codes stop working straight away.",
                            confirmLabel = "Get new codes",
                            danger = false,
                            tag = "two-step-new-codes",
                            busy = state.busy,
                            error = state.error,
                            onClearError = vm::clearError,
                            onSubmit = vm::newRecoveryCodes,
                            onCancel = vm::cancelNewCodes,
                        )
                    }
                }
            }
        }
    }
}

// ── Status: on / off / not available ─────────────────────────────────────

@Composable
private fun StatusStage(
    view: TwoStepSetup.View,
    busy: Boolean,
    error: String?,
    onTurnOn: () -> Unit,
    onTurnOff: () -> Unit,
    onNewCodes: () -> Unit,
) {
    SectionCard(
        "Two-step sign-in",
        action = {
            when (view) {
                TwoStepSetup.View.ON -> JytStatusBadge("On", JytBadgeColor.GREEN)
                TwoStepSetup.View.OFF -> JytStatusBadge("Off", JytBadgeColor.NEUTRAL)
                TwoStepSetup.View.UNAVAILABLE -> JytStatusBadge("Not available yet", JytBadgeColor.NEUTRAL)
            }
        },
    ) {
        Body(
            "After your password, ask for a 6-digit code from an authenticator app on your phone. " +
                "Someone who learns your password still cannot sign in."
        )
        when (view) {
            TwoStepSetup.View.UNAVAILABLE -> Body(
                "Two-step sign-in has not been switched on for this site yet. Nothing is wrong with " +
                    "your account. Ask JYT support if you would like to use it."
            )
            TwoStepSetup.View.OFF -> {
                Body("This covers your own sign-in. Each person on your team turns it on for themselves.")
                ErrorLine(error)
                JytPrimaryButton(
                    onClick = onTurnOn,
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("two-step-turn-on"),
                ) { Text(if (busy) "Starting…" else "Turn on") }
            }
            TwoStepSetup.View.ON -> {
                Body("This covers your own sign-in. Each person on your team turns it on for themselves.")
                JytDangerButton(
                    onClick = onTurnOff,
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("two-step-turn-off"),
                ) { Text("Turn off") }
            }
        }
    }

    if (view == TwoStepSetup.View.ON) {
        SectionCard("Recovery codes") {
            Body(
                "If you lose your phone, a recovery code signs you in instead. Each works once. " +
                    "They were shown when you turned this on."
            )
            JytSecondaryButton(
                onClick = onNewCodes,
                enabled = !busy,
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("two-step-new-codes"),
            ) { Text("Get new recovery codes") }
        }
    }
}

// ── Setting up: add the key to the authenticator app, type the first code ─

@Composable
private fun SetupStage(
    start: TwoStepStart,
    busy: Boolean,
    error: String?,
    snackbar: SnackbarHostState,
    onConfirm: (String) -> Unit,
    onCancel: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var noApp by remember { mutableStateOf(false) }
    var code by remember { mutableStateOf("") }
    val ready = TwoStep.isCodeReady(TwoStepMethod.TOTP, code)

    // A refused code is cleared so the next one starts from an empty field.
    LaunchedEffect(error) { if (error != null) code = "" }

    SectionCard("1. Add JYT to your authenticator app") {
        Body(
            "Use an authenticator app on this phone (Google Authenticator, Microsoft Authenticator, " +
                "Authy or a similar one). The button below opens it and adds JYT."
        )
        JytPrimaryButton(
            onClick = { noApp = !openInAuthenticator(context, start.otpauthUrl) },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("two-step-open-app"),
        ) { Text("Open in authenticator app") }
        if (noApp) {
            Text(
                "No authenticator app opened. Install one, or copy the key below and add it in the app by hand.",
                style = JytText.compactSmall,
                color = JytTheme.colors.fgError,
            )
        }
        // #3016 — an authenticator on another device scans this instead.
        var showQr by remember { mutableStateOf(false) }
        JytTextButton(
            onClick = { showQr = !showQr },
            modifier = Modifier.fillMaxWidth().testTag("two-step-show-qr"),
        ) { Text(if (showQr) "Hide QR code" else "Authenticator on another device? Show a QR code") }
        if (showQr) {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                QrCodeImage(
                    start.otpauthUrl,
                    label = "QR code to add JYT to an authenticator app",
                    modifier = Modifier.testTag("two-step-qr"),
                )
            }
        }
        Body("Did the app not open? Type this key into it instead:", Modifier.padding(top = 8.dp))
        SecretText(TwoStepSetup.groupSecret(start.secret), Modifier.testTag("two-step-secret"))
        JytSecondaryButton(
            onClick = {
                copySecret(context, start.secret)
                scope.launch { showCopied(snackbar, "Key copied.") }
            },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
        ) { Text("Copy key") }
    }

    SectionCard("2. Type the code from your app") {
        Body(
            "Your app now shows a 6-digit code for JYT that changes every 30 seconds. Type the one " +
                "it shows now. This turns two-step sign-in on."
        )
        JytTextField(
            value = code,
            onValueChange = { v ->
                val digits = v.filter(Char::isDigit).take(6)
                val completed = digits.length == 6 && code.length < 6
                code = digits
                // Six digits typed (or pasted): send it, as the website does.
                if (completed && !busy) onConfirm(digits)
            },
            placeholder = { Text("6-digit code") },
            singleLine = true,
            enabled = !busy,
            isError = error != null,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp).testTag("two-step-setup-code"),
        )
        ErrorLine(error)
        JytPrimaryButton(
            onClick = { onConfirm(code) },
            enabled = ready && !busy,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("two-step-setup-confirm"),
        ) { Text(if (busy) "Checking…" else "Turn on") }
        JytTextButton(onClick = onCancel, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text("Cancel", color = JytTheme.colors.fgSubtle)
        }
    }
}

// ── Recovery codes, shown once ───────────────────────────────────────────

@Composable
private fun CodesStage(
    codes: List<String>,
    justTurnedOn: Boolean,
    snackbar: SnackbarHostState,
    onDone: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var saved by remember { mutableStateOf(false) }

    SectionCard(if (justTurnedOn) "Save your recovery codes" else "Your new recovery codes") {
        if (justTurnedOn) {
            Text(
                "Two-step sign-in is now on.",
                style = JytText.compactSmallPlus,
                color = JytTheme.colors.fgBase,
            )
            Body(
                "If you lose your phone, one of these codes signs you in instead of the app. Each " +
                    "code works once. They are shown only this once, so copy them now."
            )
        } else {
            Body(
                "The old codes no longer work. Each code works once. They are shown only this " +
                    "once, so copy them now."
            )
        }
        Column(
            modifier = Modifier.padding(vertical = 8.dp).testTag("two-step-recovery-codes"),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            codes.forEach { SecretText(it) }
        }
        JytSecondaryButton(
            onClick = {
                copySecret(context, TwoStepSetup.codesText(codes))
                scope.launch { showCopied(snackbar, "Codes copied.") }
            },
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Copy codes") }
        Row(
            verticalAlignment = Alignment.Top,
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 8.dp)
                .toggleable(value = saved, role = Role.Checkbox, onValueChange = { saved = it })
                .testTag("two-step-codes-saved"),
        ) {
            Checkbox(checked = saved, onCheckedChange = null, modifier = Modifier.padding(end = 8.dp, top = 2.dp))
            Text(
                "I have saved these codes somewhere safe",
                style = JytText.small,
                color = JytTheme.colors.fgBase,
                modifier = Modifier.weight(1f),
            )
        }
        JytPrimaryButton(
            onClick = onDone,
            enabled = saved,
            modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("two-step-codes-done"),
        ) { Text("Done") }
    }
}

// ── A current code first: before turning it off, or making new codes ─────

/**
 * Asks for a current code before something sensitive. An authenticator code,
 * or a recovery code when the phone is lost. The server checks the code; this
 * only collects it. [tag] prefixes the test tags.
 */
@Composable
private fun CodeStage(
    title: String,
    appBody: String,
    recoveryBody: String,
    confirmLabel: String,
    danger: Boolean,
    tag: String,
    busy: Boolean,
    error: String?,
    onClearError: () -> Unit,
    onSubmit: (TwoStepMethod, String) -> Unit,
    onCancel: () -> Unit,
) {
    var method by remember { mutableStateOf(TwoStepMethod.TOTP) }
    var code by remember { mutableStateOf("") }
    val isRecovery = method == TwoStepMethod.RECOVERY_CODE
    val ready = TwoStep.isCodeReady(method, code)

    LaunchedEffect(error) { if (error != null) code = "" }

    SectionCard(title) {
        Body(if (isRecovery) recoveryBody else appBody)
        if (isRecovery) {
            JytTextField(
                value = code,
                onValueChange = { code = it.trim() },
                placeholder = { Text("Recovery code") },
                singleLine = true,
                enabled = !busy,
                isError = error != null,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp).testTag("$tag-recovery"),
            )
        } else {
            JytTextField(
                value = code,
                onValueChange = { code = it.filter(Char::isDigit).take(6) },
                placeholder = { Text("6-digit code") },
                singleLine = true,
                enabled = !busy,
                isError = error != null,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                modifier = Modifier.fillMaxWidth().padding(top = 4.dp).testTag("$tag-code"),
            )
        }
        ErrorLine(error)
        val confirmModifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("$tag-confirm")
        val confirmText = if (busy) "Checking…" else confirmLabel
        if (danger) {
            JytDangerButton(
                onClick = { onSubmit(method, code) },
                enabled = ready && !busy,
                modifier = confirmModifier,
            ) { Text(confirmText) }
        } else {
            JytPrimaryButton(
                onClick = { onSubmit(method, code) },
                enabled = ready && !busy,
                modifier = confirmModifier,
            ) { Text(confirmText) }
        }
        JytTextButton(
            onClick = {
                method = if (isRecovery) TwoStepMethod.TOTP else TwoStepMethod.RECOVERY_CODE
                code = ""
                onClearError()
            },
            enabled = !busy,
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text(
                if (isRecovery) "Use a code from the app" else "Lost your phone? Use a recovery code",
                color = JytTheme.colors.fgSubtle,
            )
        }
        JytTextButton(onClick = onCancel, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
            Text("Cancel", color = JytTheme.colors.fgSubtle)
        }
    }
}

// ── Small pieces ─────────────────────────────────────────────────────────

@Composable
private fun Body(text: String, modifier: Modifier = Modifier) {
    Text(text, style = JytText.small, color = JytTheme.colors.fgSubtle, modifier = modifier)
}

@Composable
private fun ErrorLine(error: String?) {
    if (error != null) {
        Text(error, style = JytText.compactSmall, color = JytTheme.colors.fgError)
    }
}

/** A key or code, in fixed-width letters so it can be read off and typed. */
@Composable
private fun SecretText(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        style = JytText.compactMediumPlus.copy(fontFamily = FontFamily.Monospace),
        color = JytTheme.colors.fgBase,
        modifier = modifier,
    )
}

/** Hand the key to whichever authenticator app is on the phone. False when
 *  there is none (or it cannot be opened): the key can still be typed in. */
private fun openInAuthenticator(context: Context, otpauthUrl: String): Boolean =
    try {
        context.startActivity(
            Intent(Intent.ACTION_VIEW, Uri.parse(otpauthUrl)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        )
        true
    } catch (_: ActivityNotFoundException) {
        false
    } catch (_: SecurityException) {
        false
    }

/** Copy a key or codes, marked as sensitive so Android 13+ hides the text in
 *  its "copied" preview. */
private fun copySecret(context: Context, text: String) {
    val clipboard = context.getSystemService(ClipboardManager::class.java) ?: return
    val clip = ClipData.newPlainText("JYT Partner", text)
    clip.description.extras = PersistableBundle().apply {
        putBoolean("android.content.extra.IS_SENSITIVE", true)
    }
    clipboard.setPrimaryClip(clip)
}

/** Android 13+ shows its own "copied" note; older phones need ours. */
private suspend fun showCopied(snackbar: SnackbarHostState, message: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) snackbar.showSnackbar(message)
}
