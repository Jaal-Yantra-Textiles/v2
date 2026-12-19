package com.jyt.partner.assistant

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/**
 * A question typed into Home's ask bar, waiting for the Assistant to ask it.
 * Home sets it and opens the Assistant (a tab, or a pushed screen for
 * individuals); the Assistant takes it once and starts a fresh chat with it.
 */
object AssistantHandoff {
    var pending by mutableStateOf<String?>(null)

    fun take(): String? = pending?.also { pending = null }
}
