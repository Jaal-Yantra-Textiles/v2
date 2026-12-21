package com.jyt.partner.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import com.jyt.partner.ui.theme.JytShape
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.ui.composed
import androidx.compose.ui.focus.onFocusEvent
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.layout.width
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.testTag
import com.jyt.partner.AuthViewModel
import com.jyt.partner.api.TwoStep
import com.jyt.partner.api.TwoStepMethod
import com.jyt.partner.api.TwoStepPending
import com.jyt.partner.R

/** Sign-in — the LoginView counterpart. */
@Composable
fun LoginScreen(auth: AuthViewModel, onCreateAccount: () -> Unit = {}) {
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    // Phone number + PIN (#2320).
    var usePhone by rememberSaveable { mutableStateOf(false) }
    var phone by rememberSaveable { mutableStateOf("") }
    var pin by rememberSaveable { mutableStateOf("") }
    val error by auth.loginError.collectAsState()
    val signingIn by auth.signingIn.collectAsState()
    // Two-step sign-in: the first step passed and a code is owed.
    val twoStep by auth.twoStep.collectAsState()
    val context = androidx.compose.ui.platform.LocalContext.current

    Column(
        modifier = Modifier
            .fillMaxSize()
            // Edge-to-edge: keep clear of the system bars and the keyboard
            // (the window no longer shrinks for it).
            .safeDrawingPadding()
            // Scrollable so the window shrinking for the keyboard (adjustResize)
            // can't push the fields off-screen; each field brings itself into
            // view on focus.
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
      // Partner web's login: a narrow centred column on bg-subtle — avatar
      // box, h1 heading, one subtle line, then the form.
      Column(
        modifier = Modifier.widthIn(max = 360.dp).fillMaxWidth(),
        horizontalAlignment = Alignment.CenterHorizontally,
      ) {
        LunaTile()
        Spacer(Modifier.height(16.dp))
        val pending = twoStep
        if (pending != null) {
            TwoStepStep(auth = auth, pending = pending, checking = signingIn)
        } else {
        Text(text = "Luna", style = JytText.h1, color = JytTheme.colors.fgBase)
        Spacer(Modifier.height(4.dp))
        Text(
            text = "Sign in to manage your design orders and production work.",
            style = JytText.small,
            color = JytTheme.colors.fgSubtle,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(16.dp))

        Row(
            horizontalArrangement = Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally),
            modifier = Modifier.fillMaxWidth(),
        ) {
            MethodButton("Email", selected = !usePhone) {
                usePhone = false
                auth.loginError.value = null
            }
            MethodButton("Phone", selected = usePhone) {
                usePhone = true
                auth.loginError.value = null
            }
        }
        Spacer(Modifier.height(12.dp))

        run {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (usePhone) {
                    JytTextField(
                        value = phone,
                        onValueChange = { phone = it },
                        placeholder = { Text("Phone number") },
                        singleLine = true,
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Phone),
                        modifier = Modifier.fillMaxWidth().bringIntoViewOnFocus(),
                    )
                    JytTextField(
                        value = pin,
                        onValueChange = { v -> pin = v.filter(Char::isDigit).take(6) },
                        placeholder = { Text("6-digit PIN") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                        modifier = Modifier.fillMaxWidth().bringIntoViewOnFocus(),
                    )
                } else {
                    JytTextField(
                        value = email,
                        onValueChange = { email = it },
                        placeholder = { Text("Email") },
                        singleLine = true,
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Email),
                        modifier = Modifier.fillMaxWidth().bringIntoViewOnFocus(),
                    )
                    JytTextField(
                        value = password,
                        onValueChange = { password = it },
                        placeholder = { Text("Password") },
                        singleLine = true,
                        visualTransformation = PasswordVisualTransformation(),
                        modifier = Modifier.fillMaxWidth().bringIntoViewOnFocus(),
                    )
                }
                if (error != null) {
                    Text(
                        text = error ?: "",
                        style = JytText.compactSmall,
                        color = JytTheme.colors.fgError,
                    )
                }
                JytPrimaryButton(
                    onClick = {
                        if (usePhone) {
                            if (phone.isBlank() || pin.length != 6) {
                                auth.loginError.value = "Enter your phone number and 6-digit PIN."
                            } else {
                                auth.loginWithPhone(context = context, phone = phone, pin = pin)
                                pin = ""
                            }
                        } else if (email.isBlank() || password.isBlank()) {
                            auth.loginError.value = "Enter your email and password."
                        } else {
                            auth.login(context = context, email = email, password = password)
                        }
                    },
                    enabled = !signingIn,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    if (signingIn) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = JytTheme.colors.contrastFgPrimary,
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(text = "Signing in…")
                    } else {
                        Text(text = "Sign in")
                    }
                }
                // #2717 — new partners sign up in the app.
                JytTextButton(onClick = {
                    auth.loginError.value = null
                    onCreateAccount()
                }, modifier = Modifier.fillMaxWidth()) {
                    Text("New to Luna? Create an account", color = JytTheme.colors.fgSubtle)
                }
                if (usePhone) {
                    Text(
                        text = "Set your phone number and PIN in your profile on the partner dashboard first. Forgot your PIN? Sign in with email and set a new one.",
                        style = JytText.xsmall,
                        color = JytTheme.colors.fgMuted,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
        }
      }
    }
}

/**
 * The second step of signing in: the 6-digit code from the authenticator app,
 * or a recovery code when the phone with the authenticator is lost.
 *
 * Nothing is stored until the server accepts the code. Until then the person
 * is not signed in, and going back simply drops the half-finished sign-in.
 * The code is plain `remember` state: it must not outlive the screen.
 */
@Composable
private fun TwoStepStep(auth: AuthViewModel, pending: TwoStepPending, checking: Boolean) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val canUseApp = TwoStepMethod.TOTP in pending.methods
    val canUseRecovery = TwoStepMethod.RECOVERY_CODE in pending.methods
    var method by remember(pending.challengeId) {
        mutableStateOf(if (canUseApp) TwoStepMethod.TOTP else TwoStepMethod.RECOVERY_CODE)
    }
    var code by remember(pending.challengeId) { mutableStateOf("") }
    val error by auth.twoStepError.collectAsState()
    val isRecovery = method == TwoStepMethod.RECOVERY_CODE
    val ready = TwoStep.isCodeReady(method, code)

    // A refused code is cleared so the next one starts from an empty field.
    androidx.compose.runtime.LaunchedEffect(error) { if (error != null) code = "" }

    val submit = {
        if (!checking && ready) auth.verifyTwoStep(context, method, code)
    }

    Text(text = "Enter your code", style = JytText.h1, color = JytTheme.colors.fgBase)
    Spacer(Modifier.height(4.dp))
    Text(
        text = if (isRecovery) "Type one of your recovery codes. Each code works once."
        else "Open your authenticator app and type the 6-digit code it shows for JYT.",
        style = JytText.small,
        color = JytTheme.colors.fgSubtle,
        textAlign = TextAlign.Center,
    )
    Spacer(Modifier.height(16.dp))
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (isRecovery) {
            JytTextField(
                value = code,
                onValueChange = { code = it.trim() },
                placeholder = { Text("Recovery code") },
                singleLine = true,
                enabled = !checking,
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                    keyboardType = KeyboardType.Password,
                    autoCorrectEnabled = false,
                ),
                modifier = Modifier.fillMaxWidth().bringIntoViewOnFocus().testTag("two-step-recovery-input"),
            )
        } else {
            JytTextField(
                value = code,
                onValueChange = { v ->
                    val digits = v.filter(Char::isDigit).take(6)
                    val completed = digits.length == 6 && code.length < 6
                    code = digits
                    // Six digits typed (or pasted): send it, as the website does.
                    if (completed && !checking) auth.verifyTwoStep(context, method, digits)
                },
                placeholder = { Text("6-digit code") },
                singleLine = true,
                enabled = !checking,
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                modifier = Modifier.fillMaxWidth().bringIntoViewOnFocus().testTag("two-step-code-input"),
            )
        }
        if (error != null) {
            Text(text = error ?: "", style = JytText.compactSmall, color = JytTheme.colors.fgError)
        }
        JytPrimaryButton(
            onClick = submit,
            enabled = ready && !checking,
            modifier = Modifier.fillMaxWidth(),
        ) {
            if (checking) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp,
                    color = JytTheme.colors.contrastFgPrimary,
                )
                Spacer(Modifier.width(8.dp))
                Text(text = "Checking…")
            } else {
                Text(text = "Sign in")
            }
        }
        if (canUseApp && canUseRecovery) {
            JytTextButton(
                onClick = {
                    method = if (isRecovery) TwoStepMethod.TOTP else TwoStepMethod.RECOVERY_CODE
                    code = ""
                    auth.twoStepError.value = null
                },
                enabled = !checking,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    if (isRecovery) "Have your authenticator app? Use a code from it"
                    else "Lost your authenticator? Use a recovery code",
                    color = JytTheme.colors.fgSubtle,
                )
            }
        }
        Text(
            text = "No authenticator and no recovery codes? Ask JYT support to reset two-step sign-in for you.",
            style = JytText.xsmall,
            color = JytTheme.colors.fgMuted,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
        JytTextButton(onClick = { auth.cancelTwoStep() }, enabled = !checking, modifier = Modifier.fillMaxWidth()) {
            Text("Back to sign in", color = JytTheme.colors.fgSubtle)
        }
    }
}

/** AvatarBox: the Luna mark on its own dark tile with the card shadow —
 *  the head of every signed-out screen (sign in, sign up, check your email). */
@Composable
internal fun LunaTile() {
    Box(
        modifier = Modifier
            .size(56.dp)
            .shadow(2.dp, JytShape.modal)
            .clip(JytShape.modal),
    ) {
        Image(
            painter = painterResource(R.drawable.ic_launcher_background),
            contentDescription = null,
            modifier = Modifier.fillMaxSize(),
        )
        Image(
            painter = painterResource(R.drawable.ic_launcher_foreground),
            contentDescription = null,
            modifier = Modifier.fillMaxSize(),
        )
    }
}

/** One option of the Email / Phone switch — partner web's small
 *  secondary (chosen) / transparent (other) button pair. */
@Composable
private fun MethodButton(label: String, selected: Boolean, onClick: () -> Unit) {
    val small = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
    if (selected) {
        JytSecondaryButton(onClick = onClick, contentPadding = small, modifier = Modifier.height(32.dp)) {
            Text(label, style = JytText.compactSmallPlus)
        }
    } else {
        JytTextButton(onClick = onClick, contentPadding = small, modifier = Modifier.height(32.dp)) {
            Text(label, style = JytText.compactSmallPlus, color = JytTheme.colors.fgSubtle)
        }
    }
}

/** Scrolls a field above the keyboard when it takes focus. The short wait
 *  lets the window finish resizing for the keyboard first. */
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
private fun Modifier.bringIntoViewOnFocus(): Modifier = composed {
    val requester = remember { BringIntoViewRequester() }
    val scope = rememberCoroutineScope()
    this
        .bringIntoViewRequester(requester)
        .onFocusEvent { state ->
            if (state.isFocused) {
                scope.launch {
                    delay(300)
                    requester.bringIntoView()
                }
            }
        }
}
