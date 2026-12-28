package com.jyt.partner.api

import com.jyt.partner.models.PartnerException
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

/**
 * Two-step sign-in in the app (#2717 / #2937).
 *
 * What must hold: a right password on an account with two-step on is NOT a
 * sign-in. The token in that answer is never stored; a session is stored only
 * after the server accepts the code. The app says it can ask for the code
 * (`x-jyt-two-step: 1`), else the server answers "use the website".
 */
class TwoStepSignInTest {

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
        tokens = FakeTokens()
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

    private fun parse(body: String) = Json.parseToJsonElement(body) as JsonObject

    private val challengeAnswer =
        """{"mfa_required":true,"token":"interim-token","mfa_challenge":{"id":"mfach_1","methods":["totp","recovery_code"]}}"""

    // ── What a sign-in answer means ─────────────────────────────────────

    @Test
    fun `a plain token is a sign-in`() {
        assertEquals(TwoStep.Outcome.SignedIn("t1"), TwoStep.signInOutcome(parse("""{"token":"t1"}""")))
    }

    @Test
    fun `a challenge answer is a code owed, never a sign-in, though it carries a token`() {
        val outcome = TwoStep.signInOutcome(parse(challengeAnswer))
        assertEquals(
            TwoStep.Outcome.CodeOwed(
                TwoStepPending("mfach_1", listOf(TwoStepMethod.TOTP, TwoStepMethod.RECOVERY_CODE), "interim-token")
            ),
            outcome,
        )
    }

    @Test
    fun `a half challenge answer is unusable, never a sign-in`() {
        // No challenge id, no known method, no token: each must refuse.
        listOf(
            """{"mfa_required":true,"token":"x"}""",
            """{"mfa_required":true,"token":"x","mfa_challenge":{"id":"c","methods":[]}}""",
            """{"mfa_required":true,"token":"x","mfa_challenge":{"id":"c","methods":["sms"]}}""",
            """{"mfa_required":true,"mfa_challenge":{"id":"c","methods":["totp"]}}""",
        ).forEach { body ->
            assertEquals(body, TwoStep.Outcome.Unusable, TwoStep.signInOutcome(parse(body)))
        }
        assertEquals(TwoStep.Outcome.Unusable, TwoStep.signInOutcome(null))
        assertEquals(TwoStep.Outcome.Unusable, TwoStep.signInOutcome(parse("{}")))
    }

    @Test
    fun `an unverified email is its own answer`() {
        assertEquals(
            TwoStep.Outcome.VerifyEmail,
            TwoStep.signInOutcome(parse("""{"verification_required":true,"token":"x"}""")),
        )
    }

    @Test
    fun `a code is ready at six digits, a recovery code at eight characters`() {
        assertTrue(TwoStep.isCodeReady(TwoStepMethod.TOTP, "123456"))
        assertFalse(TwoStep.isCodeReady(TwoStepMethod.TOTP, "12345"))
        assertFalse(TwoStep.isCodeReady(TwoStepMethod.TOTP, "12345a"))
        assertTrue(TwoStep.isCodeReady(TwoStepMethod.RECOVERY_CODE, "abcd-efgh"))
        assertFalse(TwoStep.isCodeReady(TwoStepMethod.RECOVERY_CODE, "abc"))
    }

    @Test
    fun `a refused code is read as wrong, spent or failed`() {
        assertEquals(TwoStep.VerifyFailure.WRONG_CODE, TwoStep.verifyFailure(400, "Invalid MFA code"))
        assertEquals(TwoStep.VerifyFailure.START_AGAIN, TwoStep.verifyFailure(400, "MFA challenge has expired"))
        assertEquals(TwoStep.VerifyFailure.START_AGAIN, TwoStep.verifyFailure(400, "Too many attempts"))
        assertEquals(TwoStep.VerifyFailure.START_AGAIN, TwoStep.verifyFailure(401, ""))
        assertEquals(TwoStep.VerifyFailure.FAILED, TwoStep.verifyFailure(500, ""))
        // #3016 — Medusa 2.24's exact words.
        assertEquals(TwoStep.VerifyFailure.WRONG_CODE, TwoStep.verifyFailure(400, "Invalid MFA challenge code"))
        assertEquals(TwoStep.VerifyFailure.START_AGAIN, TwoStep.verifyFailure(400, "MFA challenge has too many failed attempts"))
        assertEquals(TwoStep.VerifyFailure.WRONG_CODE, TwoStep.verifyFailure(400, "Recovery code is invalid or already used"))
        // The per-person lockout is NOT "sign in again": that would not help for 15 minutes.
        assertEquals(TwoStep.VerifyFailure.LOCKED, TwoStep.verifyFailure(400, "Too many failed MFA attempts. Try again later."))
        assertEquals(TwoStep.VerifyFailure.LOCKED, TwoStep.verifyFailure(429, ""))
        // No answer at all (network down): the challenge may still be good.
        assertEquals(TwoStep.VerifyFailure.FAILED, TwoStep.verifyFailure(null, ""))
    }

    @Test
    fun `the pending step never prints its token`() {
        val text = TwoStepPending("mfach_1", listOf(TwoStepMethod.TOTP), "secret-interim").toString()
        assertFalse(text.contains("secret-interim"))
    }

    // ── Through the real client ─────────────────────────────────────────

    @Test
    fun `email sign-in with two-step on stores nothing and says the app can ask for the code`() = runBlocking {
        enqueueJson(challengeAnswer)

        val outcome = api.login("a@jyt.test", "pw")

        assertEquals("mfach_1", outcome.twoStep?.challengeId)
        assertFalse(outcome.verificationRequired)
        assertNull("the interim token must never be stored", tokens.value)
        val sent = server.takeRequest()
        assertEquals("/auth/partner/emailpass", sent.path)
        assertEquals("1", sent.getHeader("x-jyt-two-step"))
        assertNull(sent.getHeader("Authorization"))
    }

    @Test
    fun `phone sign-in with two-step on stores nothing either`() = runBlocking {
        enqueueJson(challengeAnswer)

        val pending = api.loginWithPhone("+911234567890", "123456")

        assertEquals("interim-token", pending?.interimToken)
        assertNull(tokens.value)
        assertEquals("1", server.takeRequest().getHeader("x-jyt-two-step"))
    }

    @Test
    fun `sign-in without two-step still stores the token`() = runBlocking {
        enqueueJson("""{"token":"real-session"}""")

        val outcome = api.login("a@jyt.test", "pw")

        assertNull(outcome.twoStep)
        assertEquals("real-session", tokens.value)
    }

    @Test
    fun `a right code is checked with the interim token and only then is a session stored`() = runBlocking {
        enqueueJson(challengeAnswer)
        enqueueJson("""{"token":"real-session"}""")
        val pending = api.login("a@jyt.test", "pw").twoStep!!
        server.takeRequest()

        api.verifyTwoStep(pending, TwoStepMethod.TOTP, " 123456 ")

        val sent = server.takeRequest()
        assertEquals("/auth/mfa/challenges/mfach_1/verify", sent.path)
        assertEquals("Bearer interim-token", sent.getHeader("Authorization"))
        assertEquals("""{"method":"totp","code":"123456"}""", sent.body.readUtf8())
        assertEquals("real-session", tokens.value)
    }

    @Test
    fun `a recovery code goes as its own method`() = runBlocking {
        enqueueJson("""{"token":"real-session"}""")
        val pending = TwoStepPending("mfach_2", listOf(TwoStepMethod.RECOVERY_CODE), "interim-token")

        api.verifyTwoStep(pending, TwoStepMethod.RECOVERY_CODE, "abcd-efgh")

        assertEquals("""{"method":"recovery_code","code":"abcd-efgh"}""", server.takeRequest().body.readUtf8())
    }

    @Test
    fun `a wrong code stores nothing and keeps the server's reason`() = runBlocking {
        enqueueJson("""{"message":"Invalid MFA code"}""", code = 400)
        val pending = TwoStepPending("mfach_1", listOf(TwoStepMethod.TOTP), "interim-token")

        try {
            api.verifyTwoStep(pending, TwoStepMethod.TOTP, "000000")
            fail("a refused code must throw")
        } catch (e: PartnerException.Http) {
            assertEquals(TwoStep.VerifyFailure.WRONG_CODE, TwoStep.verifyFailure(e.status, e.serverMessage))
        }
        assertNull(tokens.value)
        // One request only: a 401/400 here is an answer, never a refresh-and-retry.
        assertEquals(1, server.requestCount)
    }

    @Test
    fun `an accepted code with no token back stores nothing`() = runBlocking {
        enqueueJson("{}")
        val pending = TwoStepPending("mfach_1", listOf(TwoStepMethod.TOTP), "interim-token")

        try {
            api.verifyTwoStep(pending, TwoStepMethod.TOTP, "123456")
            fail("no token back must throw")
        } catch (e: PartnerException) {
            assertEquals(PartnerException.InvalidResponse, e)
        }
        assertNull(tokens.value)
    }

    @Test
    fun lockoutIsShownAsTheServerSaysAndASpentCodeIsExplained() {
        assertEquals(
            "Too many failed MFA attempts. Try again later.",
            TwoStep.lockedMessage("  Too many failed MFA attempts. Try again later. "),
        )
        assertEquals(TwoStep.LOCKED_FALLBACK, TwoStep.lockedMessage(""))
        assertEquals(TwoStep.LOCKED_FALLBACK, TwoStep.lockedMessage(null))
        assertTrue(TwoStep.wrongCodeMessage(TwoStepMethod.RECOVERY_CODE).contains("already used"))
        assertTrue(TwoStep.wrongCodeMessage(TwoStepMethod.TOTP).contains("next code"))
    }
}
