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
              "province":"HP","postal_code":"176215","country_code":"in","phone":"9800000000","missing":[],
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
}
