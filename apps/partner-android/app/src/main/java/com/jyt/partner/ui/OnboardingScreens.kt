package com.jyt.partner.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.jyt.partner.AuthViewModel
import com.jyt.partner.api.PartnerApi
import com.jyt.partner.models.CreateStoreBody
import com.jyt.partner.models.SELLER_TERMS_URL
import com.jyt.partner.models.StoreMarket
import com.jyt.partner.models.WorkspaceChoice
import com.jyt.partner.ui.theme.JytText
import com.jyt.partner.ui.theme.JytTheme
import kotlinx.coroutines.launch

// #2717 — sign-up and first-run onboarding (partner-ui register,
// home-onboarding-quick and home-create-store, on the phone).

/** A centred column the auth screens share with Login. */
@Composable
private fun AuthColumn(content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .safeDrawingPadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Column(
            modifier = Modifier.widthIn(max = 420.dp).fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) { content() }
    }
}

@Composable
private fun ErrorLine(text: String?) {
    if (text != null) Text(text, style = JytText.compactSmall, color = JytTheme.colors.fgError)
}

@Composable
private fun BusyButton(label: String, busyLabel: String, busy: Boolean, enabled: Boolean = true, onClick: () -> Unit) {
    JytPrimaryButton(onClick = onClick, enabled = enabled && !busy, modifier = Modifier.fillMaxWidth()) {
        if (busy) {
            CircularProgressIndicator(
                modifier = Modifier.size(18.dp),
                strokeWidth = 2.dp,
                color = JytTheme.colors.contrastFgPrimary,
            )
            Spacer(Modifier.width(8.dp))
            Text(busyLabel)
        } else {
            Text(label)
        }
    }
}

/** Create a partner account. Ends signed in, or on "check your email". */
@Composable
fun SignUpScreen(auth: AuthViewModel, onBack: () -> Unit) {
    val context = LocalContext.current
    val awaiting by auth.awaitingVerificationFor.collectAsState()
    val error by auth.loginError.collectAsState()
    val busy by auth.signingIn.collectAsState()

    var business by rememberSaveable { mutableStateOf("") }
    var first by rememberSaveable { mutableStateOf("") }
    var last by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var acceptedTerms by rememberSaveable { mutableStateOf(false) }
    val uriHandler = LocalUriHandler.current

    val waitingEmail = awaiting
    if (waitingEmail != null) {
        CheckEmailScreen(
            auth = auth,
            email = waitingEmail,
            password = password,
            onSignIn = {
                auth.awaitingVerificationFor.value = null
                auth.loginError.value = null
                onBack()
            },
        )
        return
    }

    AuthColumn {
        Text("Create your account", style = JytText.h1, color = JytTheme.colors.fgBase)
        Text(
            "Sell what you make, or take work from brands on Luna.",
            style = JytText.small,
            color = JytTheme.colors.fgSubtle,
        )
        JytTextField(
            value = business,
            onValueChange = { business = it },
            label = { Text("Business name") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            JytTextField(
                value = first,
                onValueChange = { first = it },
                label = { Text("First name") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                modifier = Modifier.weight(1f),
            )
            JytTextField(
                value = last,
                onValueChange = { last = it },
                label = { Text("Last name") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                modifier = Modifier.weight(1f),
            )
        }
        JytTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Email") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
            modifier = Modifier.fillMaxWidth(),
        )
        JytTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Password") },
            supportingText = { Text("At least 8 characters") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
            modifier = Modifier.fillMaxWidth(),
        )
        SellerTermsSummary()
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            Checkbox(checked = acceptedTerms, onCheckedChange = { acceptedTerms = it })
            Text(
                "I accept the seller and maker terms",
                style = JytText.small,
                color = JytTheme.colors.fgBase,
                modifier = Modifier.weight(1f),
            )
        }
        JytTextButton(onClick = { uriHandler.openUri(SELLER_TERMS_URL) }) {
            Text("Read the full terms", color = JytTheme.colors.fgSubtle)
        }
        ErrorLine(error)
        BusyButton("Create account", "Creating your account…", busy) {
            val problem = signUpProblem(business, email, password, acceptedTerms)
            if (problem != null) {
                auth.loginError.value = problem
            } else {
                auth.signUp(context, email, password, business, first, last)
            }
        }
        JytTextButton(onClick = {
            auth.loginError.value = null
            onBack()
        }, modifier = Modifier.fillMaxWidth()) {
            Text("I already have an account", color = JytTheme.colors.fgSubtle)
        }
    }
}

/** The client-side checks — the server still has the last word. */
internal fun signUpProblem(
    business: String,
    email: String,
    password: String,
    acceptedTerms: Boolean = true,
): String? = when {
    business.isBlank() -> "Enter your business name."
    !email.trim().matches(Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) -> "Enter a valid email."
    password.length < 8 -> "Use a password of at least 8 characters."
    !acceptedTerms -> "Tick \"I accept\" to agree to the seller and maker terms."
    else -> null
}

/** The terms in plain words, the same points as the web portal's sign-up
 *  (partner-ui `seller-terms-summary.tsx`). The full text is on the website. */
private val TERMS_POINTS = listOf(
    "We check you first" to "For handwoven and handmade products, we visit your workshop. For everyone, a person on our team checks your details and products before they go live.",
    "Be honest, be fair" to "Describe every product truthfully. Pay the people who work with you fairly and on time. No child or forced labour, ever.",
    "Who holds the money" to "If the buyer pays through JYT, we hold it, handle refunds and tax, and pay you. If you use your own payment account, refunds, tax and paying any maker are yours.",
    "What we charge" to "Sales we collect: 2% for payments and 15% commission, taken from your payout; when a maker ships for you, the 15% is only on your share. Your own payment account: ₹1,000 a month, plus 15% on buyers we bring and on makers we onboarded.",
    "When you get paid" to "Sellers: 7 days after the buyer has everything. Makers: once the courier has the parcel.",
    "Returns" to "The seller carries returns. A maker who shipped as asked keeps their pay.",
)

@Composable
private fun SellerTermsSummary() {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
        Text("Before you join: our terms in short", style = JytText.small, color = JytTheme.colors.fgBase)
        TERMS_POINTS.forEach { (title, body) ->
            Text("$title. $body", style = JytText.compactSmall, color = JytTheme.colors.fgSubtle)
        }
    }
}

@Composable
private fun CheckEmailScreen(auth: AuthViewModel, email: String, password: String, onSignIn: () -> Unit) {
    val context = LocalContext.current
    var note by remember { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf(false) }
    AuthColumn {
        Text("Check your email", style = JytText.h1, color = JytTheme.colors.fgBase)
        Text(
            "We sent a link to $email. Open it to confirm your email, then come back and sign in.",
            style = JytText.medium,
            color = JytTheme.colors.fgSubtle,
        )
        if (note != null) Text(note!!, style = JytText.compactSmall, color = JytTheme.colors.fgSubtle)
        JytPrimaryButton(onClick = onSignIn, modifier = Modifier.fillMaxWidth()) { Text("I've confirmed, sign in") }
        JytSecondaryButton(
            onClick = {
                sending = true
                auth.resendVerification(context, email, password) { msg ->
                    note = msg
                    sending = false
                }
            },
            enabled = !sending && password.isNotEmpty(),
            modifier = Modifier.fillMaxWidth(),
        ) { Text(if (sending) "Sending…" else "Send the email again") }
    }
}

/**
 * First-run gate in front of the tabs: the essentials step (who you are,
 * business name) for a partner who has not done it, then "set up your
 * store" for a seller without one. Older verified partners skip straight
 * through — the web portal's rule ([com.jyt.partner.models.PartnerDetails.onboardingDone]).
 * If the check itself fails (offline), the tabs show: onboarding is never
 * a wall in front of work the partner already has.
 */
@Composable
fun OnboardingGate(auth: AuthViewModel, content: @Composable () -> Unit) {
    val context = LocalContext.current
    val api = remember { PartnerApi.get(context) }

    var step by remember { mutableStateOf<GateStep>(GateStep.Checking) }
    var businessName by remember { mutableStateOf("") }
    var pendingTerms by remember { mutableStateOf<List<com.jyt.partner.models.PendingTerms>>(emptyList()) }

    LaunchedEffect(Unit) {
        // #2732 — a partner who joined under older seller terms accepts the
        // current ones first, then (if JYT sends them work) the supply terms.
        // A failed check never blocks the app.
        pendingTerms = runCatching { api.pendingTerms() }.getOrNull().orEmpty()
        step = try {
            val details = api.partnerDetails()
            businessName = details.businessName ?: details.name.orEmpty()
            when {
                !details.onboardingDone -> GateStep.Essentials
                details.workspaceType == "seller" && api.partnerStores().isEmpty() -> GateStep.Store
                else -> GateStep.Done
            }
        } catch (e: Exception) {
            GateStep.Done
        }
    }

    val pending = pendingTerms.firstOrNull()
    if (pending != null && step != GateStep.Checking) {
        // key: a fresh tick box for each document.
        androidx.compose.runtime.key(pending.kind) {
            TermsStep(pending, onAccepted = { pendingTerms = pendingTerms.drop(1) })
        }
        return
    }

    when (step) {
        GateStep.Checking -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = JytTheme.colors.fgMuted)
        }
        GateStep.Essentials -> EssentialsStep(
            initialBusiness = businessName,
            onSaved = { choice, name ->
                businessName = name
                auth.refreshMe()
                step = if (choice == WorkspaceChoice.SELLER) GateStep.Store else GateStep.Done
            },
        )
        GateStep.Store -> CreateStoreStep(
            initialName = businessName,
            onDone = { step = GateStep.Done },
        )
        GateStep.Done -> content()
    }
}

private enum class GateStep { Checking, Essentials, Store, Done }

/** #2732 — the supply terms in short (the web portal shows the same, supply-terms-summary.tsx). */
private val SUPPLY_TERMS_POINTS = listOf(
    "Every job in writing" to "Each order or production run shows what to make, how many, the price and the date. Accepting it in the portal or app is your agreement.",
    "Quality check on arrival" to "We check goods when they reach us. If pieces fail, you remake or repair them at your cost within the time we agree. If that can't be done, we don't pay for those pieces.",
    "When you get paid" to "Within 15 days of the goods reaching us and passing the quality check, for the pieces that passed.",
    "Our designs stay ours" to "Designs, patterns, samples and photos we give you belong to JYT (or our customer). Don't make or sell them for anyone else unless we agree in writing.",
    "Our materials stay ours" to "Use material we give you only for our job and return what's left.",
)

/** #2732 — existing partners accept the CURRENT seller and maker terms
 *  (the web portal asks the same since #2832). Not dismissable: the only
 *  way on is to accept, or to sign out from the web. */
@Composable
private fun TermsStep(pending: com.jyt.partner.models.PendingTerms, onAccepted: () -> Unit) {
    val terms = pending.status
    val supply = pending.kind == com.jyt.partner.models.TermsKind.SUPPLY
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val uri = LocalUriHandler.current
    var ticked by rememberSaveable { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }

    AuthColumn {
        Text(
            if (supply) "Our terms for making for JYT" else "Our seller and maker terms have changed",
            style = JytText.h1,
            color = JytTheme.colors.fgBase,
        )
        Text(
            if (supply) "You make or supply goods for JYT. These terms cover quality checks, when you are paid, and our designs."
            else "Please read and accept the current terms to keep using JYT.",
            style = JytText.small,
            color = JytTheme.colors.fgSubtle,
        )
        if (supply) {
            SUPPLY_TERMS_POINTS.forEach { (title, body) ->
                Text(
                    androidx.compose.ui.text.buildAnnotatedString {
                        withStyle(androidx.compose.ui.text.SpanStyle(fontWeight = androidx.compose.ui.text.font.FontWeight.SemiBold)) {
                            append("$title. ")
                        }
                        append(body)
                    },
                    style = JytText.compactSmall,
                    color = JytTheme.colors.fgSubtle,
                )
            }
        }
        JytSecondaryButton(onClick = { uri.openUri(terms.url) }, modifier = Modifier.fillMaxWidth()) {
            Text("Read the terms")
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = ticked, onCheckedChange = { ticked = it })
            Text(
                if (supply) "I have read and accept the terms for making and supplying for JYT"
                else "I have read and accept the seller and maker terms",
                style = JytText.compactSmall,
                color = JytTheme.colors.fgBase,
            )
        }
        ErrorLine(error)
        BusyButton("Accept", "Saving…", saving) {
            if (!ticked) {
                error = "Tick the box to accept the terms."
                return@BusyButton
            }
            saving = true
            error = null
            scope.launch {
                try {
                    val after = PartnerApi.get(context).acceptTerms(terms.currentVersion, pending.kind)
                    if (after?.needsAcceptance == true) error = "The terms changed again. Read them and accept once more."
                    else onAccepted()
                } catch (e: Exception) {
                    error = e.message ?: "Could not save. Try again."
                } finally {
                    saving = false
                }
            }
        }
    }
}

@Composable
private fun EssentialsStep(initialBusiness: String, onSaved: (WorkspaceChoice, String) -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var choice by rememberSaveable { mutableStateOf<WorkspaceChoice?>(null) }
    var business by rememberSaveable { mutableStateOf(initialBusiness) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }

    AuthColumn {
        Text("Welcome to Luna", style = JytText.h1, color = JytTheme.colors.fgBase)
        Text("Two things so the app fits how you work.", style = JytText.small, color = JytTheme.colors.fgSubtle)
        JytTextField(
            value = business,
            onValueChange = { business = it },
            label = { Text("Business name") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
            modifier = Modifier.fillMaxWidth(),
        )
        Text("What do you do?", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
        WorkspaceChoice.entries.forEach { option ->
            JytCard(onClick = { choice = option }, modifier = Modifier.fillMaxWidth()) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp),
                ) {
                    RadioButton(selected = choice == option, onClick = { choice = option })
                    Column(Modifier.padding(start = 4.dp)) {
                        Text(option.title, style = JytText.compactMediumPlus, color = JytTheme.colors.fgBase)
                        Text(option.blurb, style = JytText.compactSmall, color = JytTheme.colors.fgSubtle)
                    }
                }
            }
        }
        ErrorLine(error)
        BusyButton("Continue", "Saving…", saving) {
            val picked = choice
            when {
                business.isBlank() -> error = "Enter your business name."
                picked == null -> error = "Pick what you do."
                else -> {
                    saving = true
                    error = null
                    scope.launch {
                        try {
                            PartnerApi.get(context).saveEssentials(picked, business.trim())
                            onSaved(picked, business.trim())
                        } catch (e: Exception) {
                            error = e.message ?: "Could not save. Try again."
                        } finally {
                            saving = false
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun CreateStoreStep(initialName: String, onDone: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var name by rememberSaveable { mutableStateOf(initialName) }
    var market by rememberSaveable { mutableStateOf(StoreMarket.INDIA) }
    var country by rememberSaveable { mutableStateOf(StoreMarket.INDIA.country.uppercase()) }
    var address by rememberSaveable { mutableStateOf("") }
    var city by rememberSaveable { mutableStateOf("") }
    var postal by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }

    AuthColumn {
        Text("Set up your store", style = JytText.h1, color = JytTheme.colors.fgBase)
        Text(
            "Where you sell and where your stock is kept. You can change these later.",
            style = JytText.small,
            color = JytTheme.colors.fgSubtle,
        )
        JytTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text("Store name") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        Text("You sell in", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
        StoreMarket.entries.forEach { m ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                RadioButton(selected = market == m, onClick = {
                    market = m
                    country = m.country.uppercase()
                })
                Text(m.label, style = JytText.compactMedium, color = JytTheme.colors.fgBase)
            }
        }
        Spacer(Modifier.height(4.dp))
        Text("Your warehouse or workshop", style = JytText.compactSmallPlus, color = JytTheme.colors.fgBase)
        JytTextField(
            value = address,
            onValueChange = { address = it },
            label = { Text("Address") },
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            JytTextField(
                value = city,
                onValueChange = { city = it },
                label = { Text("City") },
                singleLine = true,
                modifier = Modifier.weight(1f),
            )
            JytTextField(
                value = postal,
                onValueChange = { postal = it },
                label = { Text("PIN / postcode") },
                singleLine = true,
                modifier = Modifier.weight(1f),
            )
        }
        JytTextField(
            value = country,
            onValueChange = { country = it.filter(Char::isLetter).take(2).uppercase() },
            label = { Text("Country code") },
            supportingText = { Text("Two letters, e.g. IN, IT, US") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth(),
        )
        ErrorLine(error)
        BusyButton("Create store", "Creating your store…", saving) {
            when {
                name.isBlank() -> error = "Enter a store name."
                address.isBlank() -> error = "Enter your warehouse address."
                country.length != 2 -> error = "Enter a two-letter country code."
                else -> {
                    saving = true
                    error = null
                    scope.launch {
                        try {
                            PartnerApi.get(context).createStore(
                                storeBody(name, market, country, address, city, postal)
                            )
                            onDone()
                        } catch (e: Exception) {
                            error = e.message ?: "Could not create the store. Try again."
                        } finally {
                            saving = false
                        }
                    }
                }
            }
        }
        JytTextButton(onClick = onDone, modifier = Modifier.fillMaxWidth()) {
            Text("Do this later", color = JytTheme.colors.fgSubtle, textAlign = TextAlign.Center)
        }
    }
}

/** The POST /partners/stores body, the same shape the web's create-store
 *  sends: region countries lower case, the stock location's upper case. */
internal fun storeBody(
    name: String,
    market: StoreMarket,
    country: String,
    address: String,
    city: String,
    postal: String,
): CreateStoreBody {
    val cc = country.trim().lowercase()
    return CreateStoreBody(
        store = CreateStoreBody.Store(
            name = name.trim(),
            supportedCurrencies = listOf(CreateStoreBody.Currency(market.currency)),
        ),
        salesChannel = CreateStoreBody.SalesChannel(name = name.trim()),
        region = CreateStoreBody.Region(
            name = market.label.substringBefore(" ·"),
            currencyCode = market.currency,
            countries = listOf(cc),
        ),
        location = CreateStoreBody.Location(
            name = "${name.trim()} warehouse",
            address = CreateStoreBody.Address(
                address1 = address.trim(),
                city = city.trim().ifEmpty { null },
                postalCode = postal.trim().ifEmpty { null },
                countryCode = cc.uppercase(),
            ),
        ),
    )
}
