package com.jyt.partner.api

import com.jyt.partner.models.AddMaterialForm
import com.jyt.partner.models.AddMaterialRequest
import com.jyt.partner.models.LocalMaterialDraft
import com.jyt.partner.models.PartnerException
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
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

/** Add material to a run or a design: what goes on the wire (the client's
 *  own Json config decides whether blanks are omitted) and what decodes. */
class AddMaterialApiTest {

    private lateinit var server: MockWebServer
    private lateinit var api: PartnerApi

    private class FakeTokens : PartnerApi.TokenAccess {
        var value: String? = "tok"
        override fun load(context: android.content.Context?): String? = value
        override fun save(context: android.content.Context?, token: String) { value = token }
        override fun clear(context: android.content.Context?) { value = null }
    }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        api = PartnerApi.forTesting(server.url("/").toString().trimEnd('/'), FakeTokens())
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

    private fun sentJson(): JsonObject = Json.parseToJsonElement(server.takeRequest().body.readUtf8()).jsonObject

    private fun bodyOf(r: AddMaterialRequest) = (r as AddMaterialRequest.Ready).body

    @Test
    fun `catalog search encodes the query and decodes link rows`() = runBlocking {
        enqueueJson(
            """{"inventory_items":[{"inventory_item_id":"iitem_1","inventory_item":{"id":"iitem_1","title":"Indigo mul","sku":"MUL-IND"},
               "raw_materials":{"id":"rm_1","name":"Mul cotton","color":"Indigo","unit_of_measure":"Meter","composition":"100% cotton","unit_cost":"180","metadata":{},"media":null}}],
               "count":1,"offset":0,"limit":30}"""
        )
        val res = api.materialCatalog(query = "mul cotton")
        val req = server.takeRequest()
        assertEquals("/partners/inventory-items/raw-materials", req.requestUrl?.encodedPath)
        assertEquals("mul cotton", req.requestUrl?.queryParameter("q"))
        assertEquals("30", req.requestUrl?.queryParameter("limit"))
        val row = res.inventoryItems.single()
        assertEquals("iitem_1", row.itemId)
        assertEquals("Mul cotton", row.displayName)
        assertEquals("Indigo · 100% cotton · Meter · MUL-IND", row.details)
    }

    @Test
    fun `run add with a catalog item sends only the id and a decimal quantity`() = runBlocking {
        enqueueJson(
            """{"inventory_item_id":"iitem_1","material_created":false,"added_to_design":true,"added_to_run":true,
               "materials":[{"inventory_item_id":"iitem_1","planned_quantity":2.5,"note":null}],"materials_constrained":true}""",
            code = 201,
        )
        val res = api.addRunMaterial("prun_1", bodyOf(AddMaterialForm.forCatalog("iitem_1", "2.5", "")))
        val req = server.takeRequest()
        assertEquals("POST", req.method)
        assertEquals("/partners/production-runs/prun_1/materials", req.requestUrl?.encodedPath)
        val sent = Json.parseToJsonElement(req.body.readUtf8()).jsonObject
        assertEquals(setOf("inventory_item_id", "planned_quantity"), sent.keys)
        assertEquals("2.5", sent["planned_quantity"]!!.jsonPrimitive.content)
        assertTrue(res.addedToRun)
        assertEquals(2.5, res.materials!!.single().plannedQuantity!!, 0.0)
    }

    @Test
    fun `run add with an own material omits every blank field`() = runBlocking {
        enqueueJson("""{"inventory_item_id":"iitem_9","material_created":true,"added_to_design":true,"added_to_run":false,"materials":[],"materials_constrained":false}""", 201)
        val draft = LocalMaterialDraft(name = "Lining", color = " ", pricePerUnit = "120", unitOfMeasure = "Meter")
        val res = api.addRunMaterial("prun_1", bodyOf(AddMaterialForm.forLocal(draft, "", "")))
        val sent = sentJson()
        assertEquals(setOf("material"), sent.keys)
        val material = sent["material"]!!.jsonObject
        assertEquals(setOf("name", "unit_of_measure", "price_per_unit"), material.keys)
        assertEquals("120.0", material["price_per_unit"]!!.jsonPrimitive.content)
        assertTrue(res.materialCreated)
        assertFalse(res.addedToRun)
    }

    @Test
    fun `design add posts to the design route`() = runBlocking {
        enqueueJson("""{"inventory_item_id":"iitem_1","material_created":false,"added_to_design":true,"inventory_items":[]}""", 201)
        val res = api.addDesignMaterial("des_1", bodyOf(AddMaterialForm.forCatalog("iitem_1", "", "use the blue")))
        val req = server.takeRequest()
        assertEquals("/partners/designs/des_1/materials", req.requestUrl?.encodedPath)
        val sent = Json.parseToJsonElement(req.body.readUtf8()).jsonObject
        assertEquals(setOf("inventory_item_id", "note"), sent.keys)
        assertTrue(res.addedToDesign)
    }

    @Test
    fun `a closed run surfaces the server's own message`() = runBlocking {
        enqueueJson("""{"type":"not_allowed","message":"This run is completed; materials can no longer be added"}""", 400)
        try {
            api.addRunMaterial("prun_1", bodyOf(AddMaterialForm.forCatalog("iitem_1", "", "")))
            fail("expected an error")
        } catch (e: PartnerException.Http) {
            assertEquals(400, e.status)
            assertEquals("This run is completed; materials can no longer be added", e.message)
        }
    }

    @Test
    fun `an odd reply after a 201 is not a failure`() = runBlocking {
        enqueueJson("""{"materials":"not-a-list"}""", 201)
        val res = api.addRunMaterial("prun_1", bodyOf(AddMaterialForm.forCatalog("iitem_1", "", "")))
        assertNull(res.inventoryItemId)
        assertFalse(res.addedToRun)
    }
}
