package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SendOnwardsTest {
    // The app's own decoder settings (PartnerApi.json).
    private val json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        explicitNulls = false
        encodeDefaults = true
    }

    private fun run(body: String): ProductionRun =
        json.decodeFromString(ProductionRun.serializer(), """{"id":"r1"$body}""")

    @Test
    fun `a run from an older server, with no send_to, still decodes`() {
        val run = run(""","status":"completed"""")
        assertNull(run.sendTo)
        assertFalse(SendOnwards.hasDestination(run.sendTo))
        assertFalse(SendOnwards.canBookCourier(run.sendTo))
    }

    @Test
    fun `a null send_to means JYT has not said yet`() {
        assertNull(run(""","send_to":null""").sendTo)
    }

    @Test
    fun `a location destination decodes and reads as a label`() {
        val sendTo = run(
            ""","send_to":{"kind":"location","name":"Dharamshala Warehouse","summary":"Dharamshala 176215",
              "location_id":"sloc_1","address_1":"Khanyara Road","address_2":null,"city":"Dharamshala",
              "province":"HP","postal_code":"176215","country_code":"in","phone":"9000000000","missing":[],
              "something_new":{"a":1}}"""
        ).sendTo!!
        assertEquals("Dharamshala Warehouse", SendOnwards.destinationName(sendTo))
        assertEquals(listOf("Khanyara Road", "Dharamshala, HP 176215"), SendOnwards.addressLines(sendTo))
        assertTrue(SendOnwards.canBookCourier(sendTo))
    }

    @Test
    fun `a customer with no name still has a destination, and missing fields block the courier only`() {
        val sendTo = run(""","send_to":{"kind":"customer","city":"Pune","missing":["pincode","phone"]}""").sendTo!!
        assertEquals("Customer", SendOnwards.destinationName(sendTo))
        assertTrue(SendOnwards.hasDestination(sendTo))
        assertFalse(SendOnwards.canBookCourier(sendTo))
        assertEquals(listOf("pincode", "phone"), SendOnwards.missingForCourier(sendTo))
    }

    @Test
    fun `offered once finished or completed, never when cancelled`() {
        assertFalse(SendOnwards.isOffered(run(""","status":"in_progress"""")))
        assertTrue(SendOnwards.isOffered(run(""","status":"in_progress","finished_at":"2026-12-23T10:00:00Z"""")))
        assertTrue(SendOnwards.isOffered(run(""","status":"completed"""")))
        assertFalse(SendOnwards.isOffered(run(""","status":"cancelled","finished_at":"2026-12-23T10:00:00Z"""")))
    }

    @Test
    fun `the hops list decodes with and without a courier`() {
        val hops = json.decodeFromString(
            GoodsTransfersResponse.serializer(),
            """{"goods_transfers":[
              {"id":"gtrf_2","quantity":1,"from_location_id":"sloc_p","to_location_id":"sloc_1","reason":"stock",
               "status":"in_transit","carrier_state":"booked",
               "shipment":{"shipment_id":"s1","carrier":"delhivery","awb":"123","tracking_url":"https://t/123"}},
              {"id":"gtrf_1","quantity":2.5,"from_location_id":"sloc_p","to_location_id":null,"to_order_id":"order_1",
               "reason":"customer","status":"draft","carrier_state":"not_booked","shipment":null}
            ]}"""
        ).goodsTransfers
        val sendTo = RunSendTo(kind = "location", name = "Dharamshala Warehouse", locationId = "sloc_1")
        assertEquals("Dharamshala Warehouse", SendOnwards.hopDestination(hops[0], sendTo))
        assertEquals("Delhivery · AWB 123", SendOnwards.carrierLine(hops[0]))
        assertEquals("On the way", SendOnwards.statusLabel(hops[0].status))
        assertEquals("Customer", SendOnwards.hopDestination(hops[1], sendTo))
        assertEquals("No courier", SendOnwards.carrierLine(hops[1]))
        assertEquals(emptyList<GoodsTransfer>(), json.decodeFromString(GoodsTransfersResponse.serializer(), "{}").goodsTransfers)
    }

    @Test
    fun `the request leaves out what was not entered and never names a destination`() {
        assertEquals("{}", json.encodeToString(CreateGoodsTransferBody.serializer(), CreateGoodsTransferBody()))
        assertEquals(
            """{"carrier":"delhivery","weight_grams":500,"dimensions_cm":{"length":30.0,"breadth":20.0}}""",
            json.encodeToString(
                CreateGoodsTransferBody.serializer(),
                CreateGoodsTransferBody(
                    carrier = "delhivery",
                    weightGrams = 500,
                    dimensionsCm = CreateGoodsTransferBody.Dimensions(length = 30.0, breadth = 20.0),
                ),
            ),
        )
    }

    @Test
    fun `the booking answer decodes with or without an AWB`() {
        val booked = json.decodeFromString(
            CreateGoodsTransferResponse.serializer(),
            """{"goods_transfer":{"transfer_id":"gtrf_1","status":"in_transit","from_location_id":"a","to_location_id":"b",
              "quantity":1,"carrier":"delhivery","awb":"123"}}"""
        ).goodsTransfer
        assertEquals("123", booked.awb)
        val recorded = json.decodeFromString(
            CreateGoodsTransferResponse.serializer(),
            """{"goods_transfer":{"transfer_id":"gtrf_2","status":"draft","to_location_id":null,"to_order_id":"order_1"}}"""
        ).goodsTransfer
        assertNull(recorded.awb)
        assertNull(recorded.carrier)
    }

    @Test
    fun `DTDC is offered first, with Delhivery and Shiprocket, under plain names`() {
        assertEquals(listOf("dtdc", "delhivery", "shiprocket"), SendOnwards.CARRIERS)
        assertEquals(listOf("DTDC", "Delhivery", "Shiprocket"), SendOnwards.CARRIERS.map { carrierLabel(it) })
    }

    @Test
    fun `a DTDC booking needs a weight, the rest do not`() {
        assertTrue(SendOnwards.needsWeight("dtdc"))
        assertFalse(SendOnwards.isParcelReady("dtdc", null))
        assertFalse(SendOnwards.isParcelReady("dtdc", 0))
        assertTrue(SendOnwards.isParcelReady("dtdc", 750))
        assertTrue(SendOnwards.isParcelReady("delhivery", null))
        assertTrue(SendOnwards.isParcelReady("shiprocket", null))
        assertTrue(SendOnwards.isParcelReady(null, null))
    }

    @Test
    fun `a DTDC request names the carrier the server books on`() {
        assertEquals(
            """{"carrier":"dtdc","weight_grams":750}""",
            json.encodeToString(
                CreateGoodsTransferBody.serializer(),
                CreateGoodsTransferBody(carrier = "dtdc", weightGrams = 750),
            ),
        )
    }

    // ── The courier's word, and waiting for JYT ─────────────────────────────

    private fun hop(body: String): GoodsTransfer = json.decodeFromString(GoodsTransfer.serializer(), body)

    @Test
    fun `a waiting India Post parcel never reads as booked`() {
        val page = json.decodeFromString(
            GoodsTransfersResponse.serializer(),
            """{"goods_transfers":[
              {"id":"gtrf_3","quantity":4,"to_location_id":"sloc_1","status":"draft","carrier_state":"waiting_confirm",
               "shipment":{"carrier":"india_post","awb":null,"status":"booking_pending"},
               "courier_booking":{"state":"waiting_confirm","pickup_date":"2027-01-05","charged_to_you":null},
               "parcel":{"transfer_id":"gtrf_3","state":"not_sent","carrier_name":"India Post",
                         "tracking_number":null,"tracking_link":null,"tracking_available":false}}
            ],"india_post":{"first_date":"2027-01-05","today_before":"14:00","windows":["10:00 and 17:00"]}}"""
        )
        val waiting = page.goodsTransfers.single()
        assertTrue(SendOnwards.isWaitingForJyt(waiting))
        assertEquals("Waiting for JYT to confirm", SendOnwards.hopStatus(waiting))
        assertEquals(ParcelWords.WAITING_NOTE, SendOnwards.bookingNote(waiting))
        assertNull(SendOnwards.trackingLink(waiting))
        assertEquals("India Post", SendOnwards.carrierLine(waiting))
        assertEquals("The postman collects it from you between 10:00 and 17:00.", page.indiaPost?.pickupHint)
        assertEquals("The postman collects it from you.", IndiaPostOffer().pickupHint)
    }

    @Test
    fun `a confirmed parcel shows the courier's word and what to do`() {
        val confirmed = hop(
            """{"id":"gtrf_4","status":"draft","carrier_state":"booked",
              "shipment":{"carrier":"india_post","awb":"NA000000001IN","tracking_url":"https://track.example.com/NA000000001IN","status":"created"},
              "courier_booking":{"state":"confirmed","pickup_date":"2027-01-05"},
              "parcel":{"state":"sent","tracking_number":"NA000000001IN",
                        "tracking_link":"https://track.example.com/NA000000001IN","tracking_available":false}}"""
        )
        assertFalse(SendOnwards.isWaitingForJyt(confirmed))
        assertEquals("Tracking not available yet", SendOnwards.hopStatus(confirmed))
        assertEquals(
            "Print the label, pack the parcel and keep it ready for the postman on 5 January 2027.",
            SendOnwards.bookingNote(confirmed),
        )
        assertEquals("https://track.example.com/NA000000001IN", SendOnwards.trackingLink(confirmed))
        assertEquals("India Post · AWB NA000000001IN", SendOnwards.carrierLine(confirmed))
    }

    @Test
    fun `the courier's states read as on the partner web`() {
        fun status(state: String, status: String = "in_transit") = SendOnwards.hopStatus(
            hop(
                """{"id":"g","status":"$status","carrier_state":"booked","shipment":{"carrier":"dtdc","awb":"D1"},
                  "parcel":{"state":"$state","tracking_number":"D1","tracking_available":true}}"""
            )
        )
        assertEquals("Sent", status("sent"))
        assertEquals("On the way", status("on_the_way"))
        assertEquals("Out for delivery", status("out_for_delivery"))
        assertEquals("Delivered, not counted in yet", status("delivered_not_counted"))
        assertEquals("Received", status("received", "delivered"))
        assertEquals("Lost on the way", status("lost", "delivered"))
        // A state this app does not know falls back to the hop's own status.
        assertEquals("On the way", status("held_at_customs"))
        // A cancelled hop is cancelled, whatever the courier row still says.
        assertEquals("Cancelled", status("sent", "cancelled"))
        // An older server sends no parcel: the old words stay.
        assertEquals("Recorded", SendOnwards.hopStatus(hop("""{"id":"g","status":"draft"}""")))
    }

    @Test
    fun `a received parcel never says tracking not available`() {
        assertEquals("Received", ParcelWords.status("received", "N1", false))
        assertEquals("Sent", ParcelWords.status("sent", "  ", false))
        assertEquals("Sent", ParcelWords.status("sent", "N1", null))
        assertNull(ParcelWords.status(null, "N1", false))
    }

    @Test
    fun `only an https link without a login can be opened`() {
        assertEquals("https://track.example.com/a?b=1", ParcelWords.safeLink("https://track.example.com/a?b=1"))
        assertNull(ParcelWords.safeLink("http://track.example.com/a"))
        assertNull(ParcelWords.safeLink("javascript:alert(1)"))
        assertNull(ParcelWords.safeLink("https://user:secret@track.example.com/a"))
        assertNull(ParcelWords.safeLink("tel:9000000000"))
        assertNull(ParcelWords.safeLink("not a link"))
        assertNull(ParcelWords.safeLink("   "))
        assertNull(ParcelWords.safeLink(null))
    }

    @Test
    fun `a pickup date that is not a date gives no note`() {
        assertEquals("5 January 2027", ParcelWords.longDate("2027-01-05"))
        assertNull(ParcelWords.longDate("2027-13-40"))
        assertNull(ParcelWords.longDate("soon"))
        assertNull(ParcelWords.longDate(null))
        assertNull(
            SendOnwards.bookingNote(
                hop("""{"id":"g","status":"draft","courier_booking":{"state":"confirmed","pickup_date":"soon"}}""")
            )
        )
    }

    // ── India Post in the courier choice ────────────────────────────────────

    @Test
    fun `India Post is offered only when the server offers it to a location`() {
        val offer = IndiaPostOffer(firstDate = "2027-01-05")
        val place = RunSendTo(kind = "location", name = "Workshop", locationId = "sloc_1")
        val customer = RunSendTo(kind = "customer", name = "A buyer")
        val incomplete = RunSendTo(kind = "location", locationId = "sloc_1", missing = listOf("pincode"))
        assertEquals(listOf("dtdc", "delhivery", "shiprocket", "india_post"), SendOnwards.carriers(offer, place))
        assertEquals("India Post", carrierLabel(SendOnwards.carriers(offer, place).last()))
        // No answer from the server (offline, older server): not offered.
        assertEquals(SendOnwards.CARRIERS, SendOnwards.carriers(null, place))
        assertFalse(SendOnwards.offersIndiaPost(offer, customer))
        assertFalse(SendOnwards.offersIndiaPost(offer, incomplete))
        assertFalse(SendOnwards.offersIndiaPost(offer, null))
    }

    @Test
    fun `India Post needs the weight and all three sizes`() {
        val full = CreateGoodsTransferBody.Dimensions(30.0, 20.0, 10.0)
        val partial = CreateGoodsTransferBody.Dimensions(30.0, 20.0, null)
        assertTrue(SendOnwards.isParcelReady("india_post", 500, full))
        assertFalse(SendOnwards.isParcelReady("india_post", 500, partial))
        assertFalse(SendOnwards.isParcelReady("india_post", null, full))
        assertFalse(SendOnwards.isParcelReady("india_post", 500))
        // The other couriers keep their own rule.
        assertTrue(SendOnwards.isParcelReady("delhivery", null, partial))
        assertFalse(SendOnwards.isParcelReady("dtdc", null, full))
    }

    @Test
    fun `the answer to an India Post parcel is waiting, not booked`() {
        val sent = json.decodeFromString(
            CreateGoodsTransferResponse.serializer(),
            """{"goods_transfer":{"transfer_id":"gtrf_5","status":"draft","carrier":"india_post",
              "shipment_id":"ship_1","booking_stage":"waiting_confirm"}}"""
        ).goodsTransfer
        assertTrue(sent.isWaitingForJyt)
        assertNull(sent.awb)
        val booked = json.decodeFromString(
            CreateGoodsTransferResponse.serializer(),
            """{"goods_transfer":{"transfer_id":"gtrf_6","carrier":"dtdc","awb":"D1"}}"""
        ).goodsTransfer
        assertFalse(booked.isWaitingForJyt)
    }
}
