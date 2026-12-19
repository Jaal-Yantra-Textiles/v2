package com.jyt.partner.models

// #2717 — the phone's Home: partner web's home page (welcome, getting
// started, what needs you) in a phone's shape.

/** One "Getting started" step. [action] names what tapping it does. */
data class StartStep(val key: Key, val title: String, val done: Boolean) {
    enum class Key { ACCOUNT, STORE, VERIFY, FIRST_PRODUCT }
}

object HomeRules {
    /**
     * The checklist, partner web's Getting Started (home.tsx) plus the step a
     * seller actually wants next: a first product. Steps that cannot apply
     * are left out: an artisan (individual) has no store or catalogue.
     */
    fun startSteps(
        workspaceType: String?,
        isVerified: Boolean,
        hasStore: Boolean,
        productCount: Int,
    ): List<StartStep> {
        val steps = mutableListOf(StartStep(StartStep.Key.ACCOUNT, "Create your account", true))
        if (workspaceType != "individual") {
            steps += StartStep(StartStep.Key.STORE, "Set up your store", hasStore)
        }
        steps += StartStep(StartStep.Key.VERIFY, "Get verified by JYT", isVerified)
        if (workspaceType != "individual") {
            steps += StartStep(StartStep.Key.FIRST_PRODUCT, "Add your first product", productCount > 0)
        }
        return steps
    }

    /** Hide the card once every step is done: it is a start, not a fixture. */
    fun showChecklist(steps: List<StartStep>): Boolean = steps.any { !it.done }

    private const val PREFS = "home"
    private fun key(partnerId: String) = "checklistDone.$partnerId"

    /** Remembered per partner once the checklist was seen complete. */
    fun checklistDismissed(context: android.content.Context, partnerId: String?): Boolean =
        partnerId != null &&
            context.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).getBoolean(key(partnerId), false)

    fun dismissChecklist(context: android.content.Context, partnerId: String?) {
        if (partnerId == null) return
        context.getSharedPreferences(PREFS, android.content.Context.MODE_PRIVATE).edit().putBoolean(key(partnerId), true).apply()
    }

    /** "Srinagar Shawl House" — the store's name first, as partner web greets. */
    fun greetingName(storeName: String?, businessName: String?, partnerName: String?): String? =
        listOf(storeName, businessName, partnerName).firstOrNull { !it.isNullOrBlank() }?.trim()
}
