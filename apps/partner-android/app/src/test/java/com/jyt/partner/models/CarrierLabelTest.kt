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

    @Test
    fun `booking_stage decodes on a shipment row and on the create response`() {
        val row = json.decodeFromString<InventoryShipment>(
            """{"id":"ishp_3","carrier":"india_post","status":"booking_pending","awb":null,"booking_stage":"awaiting_label"}"""
        )
        assertEquals("awaiting_label", row.bookingStage)
        val old = json.decodeFromString<InventoryShipment>(
            """{"id":"ishp_4","carrier":"india_post","status":"booking_pending"}"""
        )
        assertNull(old.bookingStage)
        val res = json.decodeFromString<CreateShipmentResponse>(
            """{"shipment":{"id":"ishp_5","carrier":"india_post","status":"booking_pending","awb":null,"pending":true,"booking_stage":"booking"}}"""
        )
        assertEquals("booking", res.shipment.bookingStage)
    }

    @Test
    fun `the waiting note follows booking_stage, missing or unknown reads as requested`() {
        assertEquals("Booking with India Post. This takes about a minute.", bookingPendingNote("booking", "India Post"))
        assertEquals(
            "Booked with India Post. The AWB and label will appear here soon.",
            bookingPendingNote("awaiting_label", "India Post"),
        )
        val requested = "We're booking this with India Post. The AWB and label will appear here."
        assertEquals(requested, bookingPendingNote("requested", "India Post"))
        assertEquals(requested, bookingPendingNote(null, "India Post"))
        assertEquals(requested, bookingPendingNote("paid", "India Post"))
    }

    @Test
    fun `the request confirmation says when our bot is booking`() {
        assertEquals("Booking with India Post — the AWB and label will appear here", bookingRequestedMessage("booking"))
        assertEquals("Booking requested — we'll add the AWB here", bookingRequestedMessage("requested"))
        assertEquals("Booking requested — we'll add the AWB here", bookingRequestedMessage(null))
    }

    @Test
    fun `only a booked India Post parcel gets the post-office hint`() {
        assertTrue(isBookedIndiaPost("india_post", "created", "EE123456789IN"))
        assertFalse(isBookedIndiaPost("india_post", "booking_pending", null))
        assertFalse(isBookedIndiaPost("india_post", "cancelled", "EE123456789IN"))
        assertFalse(isBookedIndiaPost("india_post", "created", null))
        assertFalse(isBookedIndiaPost("delhivery", "created", "123"))
        val row = json.decodeFromString<InventoryShipment>(
            """{"id":"ishp_6","carrier":"india_post","status":"created","tracking_number":"EE1IN"}"""
        )
        assertTrue(row.isBookedIndiaPost)
    }
}
