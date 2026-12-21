package com.jyt.partner.models

// Sign-up as a short wizard, the web portal's /register (#2939): one small
// group of fields per step, then our terms. Same steps, labels and messages
// as partner-ui `routes/register/register.tsx`.

/** The four steps, in order. */
enum class SignUpStep(val label: String) {
    BUSINESS("Your business"),
    ABOUT_YOU("About you"),
    SIGN_IN("Sign-in details"),
    TERMS("Our terms");

    val isLast: Boolean get() = this == entries.last()
    fun next(): SignUpStep = entries.getOrElse(ordinal + 1) { this }
    fun previous(): SignUpStep = entries.getOrElse(ordinal - 1) { this }

    /** "Step 2 of 4 · About you" */
    val marker: String get() = "Step ${ordinal + 1} of ${entries.size} · $label"
}

/** What the person typed so far. */
data class SignUpFields(
    val companyName: String = "",
    val handle: String = "",
    val firstName: String = "",
    val lastName: String = "",
    val email: String = "",
    val password: String = "",
)

private val EMAIL = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")

/**
 * The first problem on [step], in the web form's words, or null to move on.
 * The terms step has no fields: its button stays off until "I accept" is ticked.
 * The server still has the last word.
 */
fun signUpStepProblem(step: SignUpStep, f: SignUpFields): String? = when (step) {
    SignUpStep.BUSINESS -> when {
        f.companyName.isBlank() -> "Company name is required"
        f.handle.isBlank() -> "Handle is required"
        else -> null
    }
    SignUpStep.ABOUT_YOU -> when {
        f.firstName.isBlank() -> "First name is required"
        f.lastName.isBlank() -> "Last name is required"
        else -> null
    }
    SignUpStep.SIGN_IN -> when {
        !f.email.trim().matches(EMAIL) -> "Invalid email address"
        f.password.length < 8 -> "Password must be at least 8 characters"
        else -> null
    }
    SignUpStep.TERMS -> null
}

/** The first step with a problem (to jump back to before creating), or null. */
fun firstSignUpProblem(f: SignUpFields): Pair<SignUpStep, String>? =
    SignUpStep.entries.firstNotNullOfOrNull { s -> signUpStepProblem(s, f)?.let { s to it } }

/**
 * A handle suggested from the company name while the person has not typed
 * their own: lower case, letters and digits joined by single dashes
 * ("Loom & Co. Studio" → "loom-co-studio").
 */
fun suggestHandle(companyName: String): String =
    companyName.lowercase()
        .replace(Regex("[^a-z0-9]+"), "-")
        .trim('-')
        .take(60)
