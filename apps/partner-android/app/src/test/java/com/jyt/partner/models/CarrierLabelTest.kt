package com.jyt.partner.models

import com.jyt.partner.ui.resolveCarrier
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Carrier ids as names, the booking_pending state, and the carrier list's fallback. */
class CarrierLabelTest {

    private val json = Json { ignoreUnknownKeys = true; coerceInputValues = true; explicitNulls = false }

    @Test
    fun `known carriers get their names`() {
        assertEquals("Shiprocket", carrierLabel("shiprocket"))
        assertEquals("Delhivery", carrierLabel("delhivery"))
        assertEquals("DTDC", carrierLabel("dtdc"))
        assertEquals("India Post", carrierLabel("india_post"))
        assertEquals("India Post", carrierLabel(" INDIA_POST "))
    }

    @Test
    fun `unknown carriers are title-cased, blank is empty`() {
        assertEquals("Blue Dart", carrierLabel("blue_dart"))
        assertEquals("Xpress Bees Air", carrierLabel("xpress-bees air"))
        assertEquals("", carrierLabel(null))
        assertEquals("", carrierLabel("  "))
    }

    @Test
    fun `booking_pending is recognised`() {
        assertTrue(isBookingPendingStatus("booking_pending"))
        assertTrue(isBookingPendingStatus("BOOKING_PENDING"))
        assertFalse(isBookingPendingStatus("created"))
        assertFalse(isBookingPendingStatus(null))
    }

    @Test
    fun `a pending India Post row decodes with a null awb and reads requested_at`() {
        val row = json.decodeFromString<InventoryShipment>(
            """{"id":"ishp_1","carrier":"india_post","status":"booking_pending","awb":null,
               "created_at":"2026-11-28T10:00:00.000Z",
               "metadata":{"manual_booking":{"requested_at":"2026-11-29T04:30:00.000Z","notes":"fragile"}}}"""
        )
        assertTrue(row.isBookingPending)
        assertNull(row.awb)
        assertEquals("2026-11-29T04:30:00.000Z", row.bookingRequestedAt)
    }

    @Test
    fun `requested date falls back to created_at for an odd metadata shape`() {
        val row = json.decodeFromString<InventoryShipment>(
            """{"status":"booking_pending","created_at":"2026-11-28T10:00:00.000Z","metadata":{"manual_booking":"yes"}}"""
        )
        assertEquals("2026-11-28T10:00:00.000Z", row.bookingRequestedAt)
    }

    @Test
    fun `the India Post create response is a pending request`() {
        val res = json.decodeFromString<CreateShipmentResponse>(
            """{"shipment":{"id":"ishp_2","carrier":"india_post","status":"booking_pending","awb":null,"pending":true}}"""
        )
        assertTrue(res.shipment.isBookingPending)
        assertEquals("ishp_2", res.shipment.id)
    }

    @Test
    fun `carrier list decodes and unknown ids resolve to a bare API carrier`() {
        val list = json.decodeFromString<ShipmentCarriersResponse>(
            """{"carriers":[
              {"id":"shiprocket","label":"Shiprocket","booking":"api","rates":true,"pickup":true},
              {"id":"dtdc","label":"DTDC","booking":"api","rates":false,"pickup":false},
              {"id":"india_post","label":"India Post","booking":"manual","rates":false,"pickup":false}]}"""
        ).carriers
        assertTrue(resolveCarrier(list, "india_post").isManual)
        assertFalse(resolveCarrier(list, "dtdc").pickup)
        // Not in the server list → the fallback's row.
        assertTrue(resolveCarrier(list, "delhivery").pickup)
        val unknown = resolveCarrier(list, "blue_dart")
        assertEquals("Blue Dart", unknown.displayLabel)
        assertFalse(unknown.isManual || unknown.rates || unknown.pickup)
    }
}
