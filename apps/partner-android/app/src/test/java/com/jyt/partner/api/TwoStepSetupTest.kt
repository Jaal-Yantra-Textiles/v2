package com.jyt.partner.api

import com.jyt.partner.models.PartnerException
import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

/**
 * Turning two-step sign-in on and off from the app (Settings → Two-step
 * sign-in), the twin of partner web's Settings → Security.
 *
 * What must hold: the calls and their order match the website's; turning it
 * on stores the NEW sign-in token before anything else can run (the old one
 * is refused from that moment); and the key never prints.
 */
class TwoStepSetupTest {

    private lateinit var server: MockWebServer
    private lateinit var api: PartnerApi
    private lateinit var tokens: FakeTokens

    private class FakeTokens : PartnerApi.TokenAccess {
        @Volatile var value: String? = null
        override fun load(context: android.content.Context?): String? = value
        override fun save(context: android.content.Context?, token: String) {
            value = token
        }

        override fun clear(context: android.content.Context?) {
            value = null
        }
    }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        tokens = FakeTokens().apply { value = "old-session" }
        api = PartnerApi.forTesting(server.url("/").toString().trimEnd('/'), tokens)
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    private fun enqueueJson(body: String, code: Int = 200) {
        server.enqueue(
            MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)
        )
    }

    private fun status(available: Boolean, status: String, enabled: String? = null, pending: String? = null) =
        TwoStepStatus(available, status, enabled, pending)

    private val startAnswer =
        """{"mfa_factor":{"id":"mfa_1","status":"pending"},"secret":"JBSWY3DPEHPK3PXP","otpauth_url":"otpauth://totp/JYT%20Partner:a%40jyt.test?secret=JBSWY3DPEHPK3PXP&issuer=JYT%20Partner"}"""

    // ── What the screen shows ───────────────────────────────────────────

    @Test
    fun `off and available offers turn on`() {
        assertEquals(TwoStepSetup.View.OFF, TwoStepSetup.view(status(true, "off")))
    }

    @Test
    fun `a half-finished set-up counts as off`() {
        assertEquals(TwoStepSetup.View.OFF, TwoStepSetup.view(status(true, "setting_up", pending = "mfa_p")))
    }

    @Test
    fun `not available offers nothing`() {
        assertEquals(TwoStepSetup.View.UNAVAILABLE, TwoStepSetup.view(status(false, "off")))
        assertEquals(TwoStepSetup.View.UNAVAILABLE, TwoStepSetup.view(status(false, "setting_up", pending = "p")))
        // An answer with nothing in it is "not available", never a button.
        assertEquals(TwoStepSetup.View.UNAVAILABLE, TwoStepSetup.view(TwoStepStatus()))
    }

    @Test
    fun `on stays on even when the server can no longer start a new one`() {
        assertEquals(TwoStepSetup.View.ON, TwoStepSetup.view(status(true, "on", enabled = "mfa_1")))
        assertEquals(TwoStepSetup.View.ON, TwoStepSetup.view(status(false, "on", enabled = "mfa_1")))
    }

    @Test
    fun `on with no factor to turn off is not shown as on`() {
        // Without the id "Turn off" could not work: do not offer it.
        assertEquals(TwoStepSetup.View.OFF, TwoStepSetup.view(status(true, "on")))
    }

    @Test
    fun `the label is the email, else the app's name`() {
        assertEquals("a@jyt.test", TwoStepSetup.label(" a@jyt.test "))
        assertEquals("JYT Partner", TwoStepSetup.label(""))
        assertEquals("JYT Partner", TwoStepSetup.label(null))
    }

    @Test
    fun `the key is shown in groups of four`() {
        assertEquals("JBSW Y3DP EHPK 3PXP", TwoStepSetup.groupSecret("JBSWY3DPEHPK3PXP"))
        assertEquals("JBSW Y3DP EH", TwoStepSetup.groupSecret("JBSW Y3DP\nEH"))
        assertEquals("", TwoStepSetup.groupSecret(""))
    }

    @Test
    fun `codes are copied one per line`() {
        assertEquals("aaaa-bbbb\ncccc-dddd", TwoStepSetup.codesText(listOf("aaaa-bbbb", "cccc-dddd")))
    }

    @Test
    fun `a wrong code gets our plain line, other server words are shown, silence gets the fallback`() {
        assertEquals(TwoStepSetup.CONFIRM_WRONG, TwoStepSetup.confirmError("Invalid MFA verification code"))
        assertEquals(
            "This set-up has already been finished or cancelled. Start again.",
            TwoStepSetup.confirmError("This set-up has already been finished or cancelled. Start again."),
        )
        assertEquals(TwoStepSetup.CONFIRM_FAILED, TwoStepSetup.confirmError(null))
        assertEquals(TwoStepSetup.CONFIRM_FAILED, TwoStepSetup.confirmError("  "))

        assertEquals(TwoStepSetup.TURN_OFF_WRONG, TwoStepSetup.turnOffError("Invalid MFA verification code"))
        assertEquals(TwoStepSetup.TURN_OFF_WRONG, TwoStepSetup.turnOffError("Recovery code is invalid or already used"))
        assertEquals(
            TwoStepSetup.TURN_OFF_WRONG,
            TwoStepSetup.turnOffError("MFA verification code is required to disable MFA"),
        )
        assertEquals("Try later", TwoStepSetup.turnOffError("Try later"))
        assertEquals(TwoStepSetup.TURN_OFF_FAILED, TwoStepSetup.turnOffError(null))

        assertEquals("Too many factors", TwoStepSetup.startError("Too many factors"))
        assertEquals(TwoStepSetup.START_FAILED, TwoStepSetup.startError(null))
        assertEquals(TwoStepSetup.NEW_CODES_FAILED, TwoStepSetup.newCodesError(""))
        assertEquals(TwoStepSetup.NEW_CODES_FAILED, TwoStepSetup.newCodesError(null))
        // New codes need a current code (Medusa 2.24): a wrong one is ours to word.
        assertEquals(TwoStepSetup.NEW_CODES_WRONG, TwoStepSetup.newCodesError("Invalid MFA verification code"))
        assertEquals(
            "Too many failed MFA attempts. Try again later.",
            TwoStepSetup.newCodesError("Too many failed MFA attempts. Try again later."),
        )
    }

    @Test
    fun `a started set-up never prints its key`() {
        val text = TwoStepStart("mfa_1", "JBSWY3DPEHPK3PXP", "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP").toString()
        assertFalse(text.contains("JBSWY3DPEHPK3PXP"))
        assertFalse(text.contains("otpauth"))
    }

    // ── Through the real client ─────────────────────────────────────────

    @Test
    fun `status is read with the session token`() = runBlocking {
        enqueueJson(
            """{"two_step":{"available":true,"status":"on","enabled_factor_id":"mfa_1","pending_factor_id":null}}"""
        )

        val status = api.twoStepStatus()

        assertEquals(TwoStepStatus(true, "on", "mfa_1", null), status)
        val sent = server.takeRequest()
        assertEquals("GET", sent.method)
        assertEquals("/partners/me/two-step", sent.path)
        assertEquals("Bearer old-session", sent.getHeader("Authorization"))
    }

    @Test
    fun `starting asks the server for a key, labelled as the website labels it`() = runBlocking {
        enqueueJson(startAnswer)

        val start = api.startTwoStep("a@jyt.test", pendingFactorId = null)

        assertEquals("mfa_1", start.factorId)
        assertEquals("JBSWY3DPEHPK3PXP", start.secret)
        assertEquals(true, start.otpauthUrl.startsWith("otpauth://totp/"))
        assertEquals(1, server.requestCount)
        val sent = server.takeRequest()
        assertEquals("POST", sent.method)
        assertEquals("/auth/mfa/factors", sent.path)
        assertEquals("""{"provider":"totp","issuer":"JYT Partner","label":"a@jyt.test"}""", sent.body.readUtf8())
        assertEquals("Bearer old-session", sent.getHeader("Authorization"))
    }

    @Test
    fun `starting clears a half-finished set-up first`() = runBlocking {
        enqueueJson("""{"mfa_factor":{"id":"mfa_old","status":"disabled"}}""")
        enqueueJson(startAnswer)

        api.startTwoStep("a@jyt.test", pendingFactorId = "mfa_old")

        val first = server.takeRequest()
        assertEquals("DELETE", first.method)
        assertEquals("/auth/mfa/factors/mfa_old", first.path)
        assertEquals("{}", first.body.readUtf8())
        val second = server.takeRequest()
        assertEquals("POST", second.method)
        assertEquals("/auth/mfa/factors", second.path)
    }

    @Test
    fun `starting stops when the old set-up cannot be cleared`() = runBlocking {
        enqueueJson("""{"message":"Nope"}""", code = 400)

        try {
            api.startTwoStep("a@jyt.test", pendingFactorId = "mfa_old")
            fail("must throw")
        } catch (e: PartnerException.Http) {
            assertEquals("Nope", e.serverMessage)
        }
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `a start answer with no key is an error`() = runBlocking {
        enqueueJson("""{"mfa_factor":{"id":"mfa_1","status":"pending"}}""")

        try {
            api.startTwoStep("a@jyt.test", pendingFactorId = null)
            fail("must throw")
        } catch (e: PartnerException) {
            assertEquals(PartnerException.InvalidResponse, e)
        }
    }

    @Test
    fun `confirming stores the new token before it returns the recovery codes`() = runBlocking {
        enqueueJson("""{"two_step":{"status":"on"},"recovery_codes":["aaaa-bbbb","cccc-dddd"],"token":"new-session"}""")

        val codes = api.confirmTwoStep("mfa_1", " 123456 ")

        assertEquals(listOf("aaaa-bbbb", "cccc-dddd"), codes)
        assertEquals("new-session", tokens.value)
        val sent = server.takeRequest()
        assertEquals("POST", sent.method)
        assertEquals("/partners/me/two-step/confirm", sent.path)
        assertEquals("""{"factor_id":"mfa_1","code":"123456"}""", sent.body.readUtf8())
        assertEquals("Bearer old-session", sent.getHeader("Authorization"))
    }

    @Test
    fun `the call after confirming rides on the new token`() = runBlocking {
        enqueueJson("""{"recovery_codes":["aaaa-bbbb"],"token":"new-session"}""")
        enqueueJson("""{"two_step":{"available":true,"status":"on","enabled_factor_id":"mfa_1"}}""")

        api.confirmTwoStep("mfa_1", "123456")
        api.twoStepStatus()

        server.takeRequest()
        assertEquals("Bearer new-session", server.takeRequest().getHeader("Authorization"))
    }

    @Test
    fun `confirming with no token back is an error and keeps the old token`() = runBlocking {
        enqueueJson("""{"recovery_codes":["aaaa-bbbb"]}""")

        try {
            api.confirmTwoStep("mfa_1", "123456")
            fail("no token back must throw")
        } catch (e: PartnerException) {
            assertEquals(PartnerException.InvalidResponse, e)
        }
        assertEquals("old-session", tokens.value)
    }

    @Test
    fun `a wrong first code keeps the old token and the server's reason`() = runBlocking {
        enqueueJson("""{"message":"Invalid MFA verification code"}""", code = 400)

        try {
            api.confirmTwoStep("mfa_1", "000000")
            fail("a refused code must throw")
        } catch (e: PartnerException.Http) {
            assertEquals(TwoStepSetup.CONFIRM_WRONG, TwoStepSetup.confirmError(e.serverMessage))
        }
        assertEquals("old-session", tokens.value)
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `the client still works after a refused confirm`() = runBlocking {
        // The confirm holds the refresh lock: a refusal must let go of it.
        enqueueJson("""{"message":"Invalid MFA verification code"}""", code = 400)
        enqueueJson("""{"token":"refreshed"}""")

        runCatching { api.confirmTwoStep("mfa_1", "000000") }

        assertEquals(PartnerApi.RefreshOutcome.REFRESHED, api.refreshToken())
        assertEquals("refreshed", tokens.value)
    }

    @Test
    fun `new recovery codes are asked for with a current code and how it was made`() = runBlocking {
        // Medusa 2.24 answers an empty body with a 400: `method` and `code` are required.
        enqueueJson("""{"recovery_codes":["eeee-ffff","gggg-hhhh"]}""")
        enqueueJson("""{"recovery_codes":["iiii-jjjj"]}""")

        val codes = api.newTwoStepRecoveryCodes(TwoStepMethod.TOTP, " 123456 ")
        api.newTwoStepRecoveryCodes(TwoStepMethod.RECOVERY_CODE, "aaaa-bbbb")

        assertEquals(listOf("eeee-ffff", "gggg-hhhh"), codes)
        val sent = server.takeRequest()
        assertEquals("POST", sent.method)
        assertEquals("/auth/mfa/recovery-codes", sent.path)
        assertEquals("""{"method":"totp","code":"123456"}""", sent.body.readUtf8())
        assertEquals("""{"method":"recovery_code","code":"aaaa-bbbb"}""", server.takeRequest().body.readUtf8())
        // New codes hand back no new token: the session is left alone.
        assertEquals("old-session", tokens.value)
    }

    @Test
    fun `a wrong code makes no new recovery codes`() = runBlocking {
        enqueueJson("""{"type":"not_allowed","message":"Invalid MFA verification code"}""", code = 400)

        try {
            api.newTwoStepRecoveryCodes(TwoStepMethod.TOTP, "000000")
            fail("a refused code must throw")
        } catch (e: PartnerException.Http) {
            assertEquals(TwoStepSetup.NEW_CODES_WRONG, TwoStepSetup.newCodesError(e.serverMessage))
        }
    }

    @Test
    fun `turning off sends the code and how it was made`() = runBlocking {
        enqueueJson("""{"mfa_factor":{"id":"mfa_1","status":"disabled"}}""")
        enqueueJson("""{"mfa_factor":{"id":"mfa_1","status":"disabled"}}""")

        api.turnOffTwoStep("mfa_1", TwoStepMethod.TOTP, " 123456 ")
        api.turnOffTwoStep("mfa_1", TwoStepMethod.RECOVERY_CODE, "aaaa-bbbb")

        val first = server.takeRequest()
        assertEquals("DELETE", first.method)
        assertEquals("/auth/mfa/factors/mfa_1", first.path)
        assertEquals("""{"method":"totp","code":"123456"}""", first.body.readUtf8())
        assertEquals("""{"method":"recovery_code","code":"aaaa-bbbb"}""", server.takeRequest().body.readUtf8())
        // Turning off hands back no new token: the session is left alone.
        assertEquals("old-session", tokens.value)
    }

    @Test
    fun `a wrong code does not turn it off`() = runBlocking {
        enqueueJson("""{"message":"Invalid MFA verification code"}""", code = 400)

        try {
            api.turnOffTwoStep("mfa_1", TwoStepMethod.TOTP, "000000")
            fail("a refused code must throw")
        } catch (e: PartnerException.Http) {
            assertEquals(TwoStepSetup.TURN_OFF_WRONG, TwoStepSetup.turnOffError(e.serverMessage))
        }
    }
}
