package com.jyt.partner.models

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The add-material form → request body: exactly one of catalog item / own
 *  material, decimal quantities, blank fields left out. */
class AddMaterialFormTest {

    private fun ready(r: AddMaterialRequest): AddMaterialBody {
        assertTrue("expected Ready, got $r", r is AddMaterialRequest.Ready)
        return (r as AddMaterialRequest.Ready).body
    }

    private fun invalid(r: AddMaterialRequest): String {
        assertTrue("expected Invalid, got $r", r is AddMaterialRequest.Invalid)
        return (r as AddMaterialRequest.Invalid).message
    }

    @Test
    fun `catalog pick sends only the item id, never a material`() {
        val body = ready(AddMaterialForm.forCatalog("iitem_1", "", ""))
        assertEquals("iitem_1", body.inventoryItemId)
        assertNull(body.material)
        assertNull(body.plannedQuantity)
        assertNull(body.note)
    }

    @Test
    fun `catalog without a pick is refused`() {
        assertEquals("Choose a material from the list.", invalid(AddMaterialForm.forCatalog(null, "2", "")))
        invalid(AddMaterialForm.forCatalog("  ", "2", ""))
    }

    @Test
    fun `own material sends only the material, never an item id`() {
        val body = ready(AddMaterialForm.forLocal(LocalMaterialDraft(name = " Matty Cotton "), "", ""))
        assertNull(body.inventoryItemId)
        assertEquals("Matty Cotton", body.material?.name)
    }

    @Test
    fun `own material needs a name`() {
        assertEquals("Give the material a name.", invalid(AddMaterialForm.forLocal(LocalMaterialDraft(name = "  "), "", "")))
    }

    @Test
    fun `planned quantity stays a decimal`() {
        assertEquals(2.5, ready(AddMaterialForm.forCatalog("iitem_1", "2.5", "")).plannedQuantity!!, 0.0)
        assertEquals(0.75, ready(AddMaterialForm.forCatalog("iitem_1", "0,75", "")).plannedQuantity!!, 0.0)
    }

    @Test
    fun `planned quantity must be more than zero`() {
        assertEquals("Quantity must be more than 0.", invalid(AddMaterialForm.forCatalog("iitem_1", "0", "")))
        invalid(AddMaterialForm.forCatalog("iitem_1", ".", ""))
    }

    @Test
    fun `blank optional fields become null, not empty strings`() {
        val body = ready(
            AddMaterialForm.forLocal(
                LocalMaterialDraft(
                    name = "Lining",
                    description = " ",
                    composition = "",
                    materialType = "",
                    color = "  ",
                    unitOfMeasure = "",
                    width = "",
                    weight = "",
                    grade = "",
                    specifications = listOf("" to "x", "weave" to " ", " " to " "),
                    pricePerUnit = "",
                    quantityOnHand = " ",
                ),
                plannedQuantity = " ",
                note = "  ",
            )
        )
        val m = body.material!!
        assertNull(m.description); assertNull(m.composition); assertNull(m.materialType)
        assertNull(m.color); assertNull(m.unitOfMeasure); assertNull(m.width)
        assertNull(m.weight); assertNull(m.grade); assertNull(m.specifications)
        assertNull(m.pricePerUnit); assertNull(m.quantityOnHand); assertNull(m.photos)
        assertNull(m.currency)
        assertNull(body.plannedQuantity); assertNull(body.note)
    }

    @Test
    fun `filled fields are trimmed and carried`() {
        val body = ready(
            AddMaterialForm.forLocal(
                LocalMaterialDraft(
                    name = "Matty",
                    composition = " 100% cotton ",
                    materialType = "Fabric",
                    color = "Indigo",
                    unitOfMeasure = "Meter",
                    width = "44 in",
                    specifications = listOf(" weave " to " plain ", "gsm" to "120"),
                    pricePerUnit = "180.50",
                    quantityOnHand = "12.5",
                    photos = listOf("https://cdn.example/a.jpg"),
                ),
                plannedQuantity = "3.25",
                note = " cut on the bias ",
            )
        )
        val m = body.material!!
        assertEquals("100% cotton", m.composition)
        assertEquals("Fabric", m.materialType)
        assertEquals("Meter", m.unitOfMeasure)
        assertEquals(mapOf("weave" to "plain", "gsm" to "120"), m.specifications)
        assertEquals(180.5, m.pricePerUnit!!, 0.0)
        assertEquals(12.5, m.quantityOnHand!!, 0.0)
        assertEquals(listOf("https://cdn.example/a.jpg"), m.photos)
        assertEquals(3.25, body.plannedQuantity!!, 0.0)
        assertEquals("cut on the bias", body.note)
    }

    @Test
    fun `a free price of zero is allowed, a bad price is not`() {
        assertEquals(0.0, ready(AddMaterialForm.forLocal(LocalMaterialDraft(name = "x", pricePerUnit = "0"), "", "")).material!!.pricePerUnit!!, 0.0)
        invalid(AddMaterialForm.forLocal(LocalMaterialDraft(name = "x", pricePerUnit = "-1"), "", ""))
        invalid(AddMaterialForm.forLocal(LocalMaterialDraft(name = "x", pricePerUnit = "abc"), "", ""))
    }

    @Test
    fun `a unit outside the server's list is refused`() {
        invalid(AddMaterialForm.forLocal(LocalMaterialDraft(name = "x", unitOfMeasure = "Bundle"), "", ""))
    }

    @Test
    fun `an over-long note is refused`() {
        invalid(AddMaterialForm.forCatalog("iitem_1", "", "a".repeat(AddMaterialForm.NOTE_MAX + 1)))
    }

    @Test
    fun `confirmation says where it landed and mentions approval only for a priced new material`() {
        assertEquals(
            "Added to this run. Your price is sent for approval.",
            AddMaterialForm.runConfirmation(AddRunMaterialResponse(materialCreated = true, addedToRun = true), priced = true),
        )
        assertEquals(
            "Added to the design's materials for this run.",
            AddMaterialForm.runConfirmation(AddRunMaterialResponse(addedToDesign = true), priced = false),
        )
        assertEquals(
            "This material is already on this run.",
            AddMaterialForm.runConfirmation(AddRunMaterialResponse(), priced = false),
        )
        assertEquals(
            "Added to this design.",
            AddMaterialForm.designConfirmation(AddDesignMaterialResponse(addedToDesign = true), priced = true),
        )
    }
}
