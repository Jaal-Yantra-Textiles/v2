package com.jyt.partner.models

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The sign-up wizard follows the web's /register: same steps, same messages. */
class SignUpWizardTest {

    private val ok = SignUpFields(
        companyName = "Loom House",
        handle = "loom-house",
        firstName = "Asha",
        lastName = "Rao",
        email = "asha@example.com",
        password = "password1",
    )

    @Test
    fun `four steps in the web's order, terms last`() {
        assertEquals(
            listOf("Your business", "About you", "Sign-in details", "Our terms"),
            SignUpStep.entries.map { it.label },
        )
        assertEquals("Step 2 of 4 · About you", SignUpStep.ABOUT_YOU.marker)
        assertTrue(SignUpStep.TERMS.isLast)
        assertFalse(SignUpStep.SIGN_IN.isLast)
        assertEquals(SignUpStep.TERMS, SignUpStep.TERMS.next())
        assertEquals(SignUpStep.BUSINESS, SignUpStep.BUSINESS.previous())
    }

    @Test
    fun `each step checks only its own fields`() {
        val empty = SignUpFields()
        assertEquals("Company name is required", signUpStepProblem(SignUpStep.BUSINESS, empty))
        assertEquals("Handle is required", signUpStepProblem(SignUpStep.BUSINESS, empty.copy(companyName = "X")))
        assertEquals("First name is required", signUpStepProblem(SignUpStep.ABOUT_YOU, empty))
        assertEquals("Last name is required", signUpStepProblem(SignUpStep.ABOUT_YOU, empty.copy(firstName = "A")))
        assertEquals("Invalid email address", signUpStepProblem(SignUpStep.SIGN_IN, ok.copy(email = "not-an-email")))
        assertEquals(
            "Password must be at least 8 characters",
            signUpStepProblem(SignUpStep.SIGN_IN, ok.copy(password = "short")),
        )
        // the business step passes even though later steps are still empty
        assertNull(signUpStepProblem(SignUpStep.BUSINESS, empty.copy(companyName = "X", handle = "x")))
        assertNull(signUpStepProblem(SignUpStep.TERMS, empty))
        SignUpStep.entries.forEach { assertNull(signUpStepProblem(it, ok)) }
    }

    @Test
    fun `before creating, the first failing step is the one to go back to`() {
        assertNull(firstSignUpProblem(ok))
        assertEquals(
            SignUpStep.ABOUT_YOU to "Last name is required",
            firstSignUpProblem(ok.copy(lastName = " ")),
        )
    }

    @Test
    fun `handle suggested from the company name`() {
        assertEquals("loom-co-studio", suggestHandle("Loom & Co. Studio"))
        assertEquals("", suggestHandle("  "))
        assertEquals("a1-b", suggestHandle("--A1  b--"))
    }

    @Test
    fun `sign-up stamps the terms version the backend and web portal use`() {
        assertEquals("2026-12-11", SELLER_TERMS_VERSION)
    }
}
