package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class DesignPlanTest {
    // The app's own decoder settings (PartnerApi.json).
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        explicitNulls = false
        encodeDefaults = true
    }

    private fun parcels(body: String): List<DesignParcelRow> =
        json.decodeFromString(DesignPlanResponse.serializer(), body).plan!!.parcels

    @Test
    fun `only the steps with a parcel become rows`() {
        val rows = parcels(
            """{"plan":{"quantity":12,"needs":[],"partners":[],"phases":[
              {"key":"design","pieces":null,"steps":[{"id":"design:design","key":"design","state":"done","parcel":null}]},
              {"key":"sample","pieces":1,"steps":[
                {"id":"sample:fabric_courier","key":"fabric_courier","state":"done","who":{"kind":"courier","name":"DTDC"},
                 "parcel":{"state":"received","carrier":"DTDC","tracking_number":"D100","tracking_url":"https://track.example.com/D100"}},
                {"id":"sample:sample_make","key":"sample_make","state":"done","parcel":null},
                {"id":"sample:sample_courier","key":"sample_courier","state":"waiting",
                 "parcel":{"state":"not_sent","carrier":"india_post","tracking_number":null,"tracking_url":null}}]},
              {"key":"full","pieces":12,"steps":[
                {"id":"full:stage_courier:1","key":"stage_courier","state":"in_progress",
                 "parcel":{"state":"sent","carrier":"India Post","tracking_number":"NA000000002IN",
                           "tracking_url":"https://track.example.com/NA000000002IN","tracking_available":false}},
                {"id":"full:courier","key":"courier","state":"later","parcel":null}]}
            ]}}"""
        )
        assertEquals(listOf("sample:fabric_courier", "sample:sample_courier", "full:stage_courier:1"), rows.map { it.id })
        assertEquals(
            listOf("Send the fabric to the maker", "Send the sample to you", "Send the pieces to the next maker"),
            rows.map { it.title },
        )
        assertEquals(listOf("Sample", "Sample", "Full order"), rows.map { it.phase })
        assertEquals("DTDC · AWB D100", rows[0].courierLine)
        assertEquals("Received", rows[0].status)
        assertEquals("https://track.example.com/D100", rows[0].link)
        // The waiting state: named courier, no number, no link.
        assertEquals("Not sent yet", rows[1].status)
        assertEquals("India Post", rows[1].courierLine)
        assertNull(rows[1].link)
        // A number the courier has said nothing about.
        assertEquals("Tracking not available yet", rows[2].status)
        assertEquals("India Post · AWB NA000000002IN", rows[2].courierLine)
    }

    @Test
    fun `the courier is never shown as a raw id`() {
        val row = parcels(
            """{"plan":{"phases":[{"key":"full","steps":[
              {"id":"a","key":"courier","parcel":{"state":"on_the_way","carrier":"india_post","tracking_number":"N1"}}]}]}}"""
        ).single()
        assertEquals("India Post", row.courier)
        assertEquals("Deliver to you", row.title)
        assertFalse(row.courierLine.orEmpty().contains("india_post"))
    }

    @Test
    fun `an unsafe link is left out and a handed over parcel has no courier line`() {
        val rows = parcels(
            """{"plan":{"phases":[{"key":"sample","steps":[
              {"id":"a","key":"sample_courier","parcel":{"state":"sent","carrier":null,"tracking_number":"",
                "tracking_url":"http://track.example.com/x"}},
              {"id":"b","key":"something_new","parcel":{"state":"something_new","carrier":"DTDC","tracking_number":"D2",
                "tracking_url":"javascript:alert(1)"}}]}]}}"""
        )
        assertNull(rows[0].link)
        assertNull(rows[0].courierLine)
        assertEquals("Sent", rows[0].status)
        // A step and a state from a newer server: a plain title, no invented status.
        assertEquals("Parcel", rows[1].title)
        assertNull(rows[1].status)
        assertNull(rows[1].link)
    }

    @Test
    fun `a plan with no phases, or no plan, has no parcels`() {
        assertEquals(emptyList<DesignParcelRow>(), parcels("""{"plan":{"quantity":1}}"""))
        assertNull(json.decodeFromString(DesignPlanResponse.serializer(), "{}").plan)
    }
}
