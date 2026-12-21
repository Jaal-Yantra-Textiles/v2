package com.jyt.partner.api

import com.jyt.partner.models.PartnerException
import com.jyt.partner.models.StoreMarket
import com.jyt.partner.models.WorkspaceChoice
import com.jyt.partner.ui.storeBody
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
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
 * #2717 — sign-up and onboarding requests match what the /partners and
 * /auth routes take (partner-ui's register / onboarding / create-store).
 */
class SignUpOnboardingApiTest {

    private lateinit var server: MockWebServer
    private lateinit var api: PartnerApi
    private lateinit var tokens: FakeTokens

    private class FakeTokens : PartnerApi.TokenAccess {
        var value: String? = null
        override fun load(context: android.content.Context?): String? = value
        override fun save(context: android.content.Context?, token: String) { value = token }
        override fun clear(context: android.content.Context?) { value = null }
    }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        tokens = FakeTokens()
        api = PartnerApi.forTesting(server.url("/").toString().trimEnd('/'), tokens)
    }

    @After
    fun tearDown() = server.shutdown()

    private fun json(body: String, code: Int = 200) = server.enqueue(
        MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)
    )

    private fun bodyOf(r: okhttp3.mockwebserver.RecordedRequest) =
        Json.parseToJsonElement(r.body.readUtf8()).jsonObject

    @Test
    fun `sign-up with verification on - creates the partner with the interim token and never stores it`() = runBlocking {
        json("""{"token":"reg"}""")                                     // register
        json("""{"token":"interim","verification_required":true}""")   // login
        json("""{"partner":{"id":"p1"}}""")                            // POST /partners
        json("""{"token":"interim2","verification_required":true}""")  // login again: still unverified
        json("""{}""")                                                 // verification request

        val out = api.signUp("w@example.com", "password1", "Loom House", "Asha", null)

        assertTrue(out.verificationRequired)
        val register = server.takeRequest()
        assertEquals("/auth/partner/emailpass/register", register.path)
        assertNull(register.getHeader("Authorization"))

        assertEquals("/auth/partner/emailpass", server.takeRequest().path)

        val create = server.takeRequest()
        assertEquals("/partners", create.path)
        assertEquals("Bearer interim", create.getHeader("Authorization"))
        val body = bodyOf(create)
        assertEquals("Loom House", body["name"]!!.jsonPrimitive.content)
        assertEquals("w@example.com", body["admin"]!!.jsonObject["email"]!!.jsonPrimitive.content)
        assertEquals("Asha", body["admin"]!!.jsonObject["first_name"]!!.jsonPrimitive.content)
        // no handle: the server derives a unique one
        assertFalse(body.containsKey("handle"))
        // explicitNulls=false: an empty last name is left out, not sent as null
        assertFalse(body["admin"]!!.jsonObject.containsKey("last_name"))
        // the terms the person ticked "I accept" for
        assertEquals("2026-12-11", body["terms"]!!.jsonObject["version"]!!.jsonPrimitive.content)
        assertEquals("true", body["terms"]!!.jsonObject["accepted"]!!.jsonPrimitive.content)

        assertEquals("/auth/partner/emailpass", server.takeRequest().path)
        val verify = server.takeRequest()
        assertEquals("/auth/verification/request", verify.path)
        assertEquals("Bearer interim", verify.getHeader("Authorization"))
        val v = bodyOf(verify)
        assertEquals("w@example.com", v["entity_id"]!!.jsonPrimitive.content)
        assertEquals("partner", v["metadata"]!!.jsonObject["actor_type"]!!.jsonPrimitive.content)

        // the interim token (no partner on it) must not become the session
        assertNull(tokens.value)
    }

    @Test
    fun `sign-up without verification - logs in again so the session token carries the partner`() = runBlocking {
        json("""{"token":"reg"}""")
        json("""{"token":"interim"}""")
        json("""{"partner":{"id":"p1"}}""")
        json("""{"token":"session-with-partner"}""")

        val out = api.signUp("w@example.com", "password1", "Loom House", null, null)

        assertFalse(out.verificationRequired)
        repeat(3) { server.takeRequest() }
        assertEquals("/auth/partner/emailpass", server.takeRequest().path)
        assertEquals("session-with-partner", tokens.value)
    }

    @Test
    fun `sign-up signs straight in when creating the partner verified the email`() = runBlocking {
        // The backend marks a self-serve sign-up's email verified when it
        // creates the partner, so the login after it carries a session.
        json("""{"token":"reg"}""")
        json("""{"token":"interim","verification_required":true}""")
        json("""{"partner":{"id":"p1"}}""")
        json("""{"token":"session-with-partner"}""")

        val out = api.signUp("w@example.com", "password1", "Loom House", "Asha", "Rao", handle = "loom-house")

        assertFalse(out.verificationRequired)
        server.takeRequest(); server.takeRequest()
        val create = bodyOf(server.takeRequest())
        assertEquals("loom-house", create["handle"]!!.jsonPrimitive.content)
        assertEquals("/auth/partner/emailpass", server.takeRequest().path)
        assertEquals(4, server.requestCount) // no verification email asked for
        assertEquals("session-with-partner", tokens.value)
    }

    @Test
    fun `a retry after a half-finished sign-up carries on`() = runBlocking {
        json("""{"message":"Identity with email already exists"}""", 401)
        json("""{"token":"interim","verification_required":true}""")
        json("""{"type":"invalid_data","message":"Request already authenticated as a partner."}""", 400)
        json("""{"token":"interim2","verification_required":true}""")
        json("""{}""")

        val out = api.signUp("w@example.com", "password1", "Loom House", null, null)
        assertTrue(out.verificationRequired)
        assertEquals(5, server.requestCount)
    }

    @Test
    fun `a wrong password on an existing email still fails`() = runBlocking {
        json("""{"message":"Identity with email already exists"}""", 401)
        json("""{"message":"Invalid email or password"}""", 401)
        try {
            api.signUp("w@example.com", "nope-nope", "Loom House", null, null)
            fail("expected a failure")
        } catch (e: PartnerException.Http) {
            assertEquals(401, e.status)
        }
        assertNull(tokens.value)
    }

    @Test
    fun `essentials save the persona and end onboarding - metadata keys only`() = runBlocking {
        tokens.value = "t"
        json("""{"partner":{"id":"p1"}}""")

        api.saveEssentials(WorkspaceChoice.SELLER, "Loom House")

        val r = server.takeRequest()
        assertEquals("PUT", r.method)
        assertEquals("/partners/update", r.path)
        val b = bodyOf(r)
        assertEquals("seller", b["workspace_type"]!!.jsonPrimitive.content)
        assertEquals("true", b["metadata"]!!.jsonObject["onboarding_essentials_done"]!!.jsonPrimitive.content)
        assertEquals("Loom House", b["metadata"]!!.jsonObject["business_name"]!!.jsonPrimitive.content)
        // a partner never sends these (#2725)
        assertFalse(b.containsKey("is_verified"))
        assertFalse(b.containsKey("status"))
    }

    @Test
    fun `onboarding gate reads the web portal's rule`() = runBlocking {
        tokens.value = "t"
        json("""{"partner":{"id":"a","is_verified":true,"metadata":null}}""")
        json("""{"partner":{"id":"b","is_verified":false,"metadata":{"onboarding_essentials_done":true}}}""")
        json("""{"partner":{"id":"c","is_verified":false,"metadata":{"business_name":"X"}}}""")

        assertTrue(api.partnerDetails().onboardingDone)
        assertTrue(api.partnerDetails().onboardingDone)
        val c = api.partnerDetails()
        assertFalse(c.onboardingDone)
        assertEquals("X", c.businessName)
    }

    @Test
    fun `store body matches the strict create-store validator`() = runBlocking {
        tokens.value = "t"
        json("""{"store":{"id":"s1"}}""")

        api.createStore(storeBody("Loom House", StoreMarket.INDIA, "in", "12 Mall Rd", "Kullu", ""))

        val b = bodyOf(server.takeRequest())
        assertEquals(setOf("store", "sales_channel", "region", "location"), b.keys)
        assertEquals("inr", b["store"]!!.jsonObject["supported_currencies"]!!.jsonArray[0].jsonObject["currency_code"]!!.jsonPrimitive.content)
        assertEquals("in", b["region"]!!.jsonObject["countries"]!!.jsonArray[0].jsonPrimitive.content)
        val address = b["location"]!!.jsonObject["address"]!!.jsonObject
        assertEquals("IN", address["country_code"]!!.jsonPrimitive.content)
        assertEquals("Kullu", address["city"]!!.jsonPrimitive.content)
        // empty postcode is left out, not sent as "" or null
        assertFalse(address.containsKey("postal_code"))
    }

}
