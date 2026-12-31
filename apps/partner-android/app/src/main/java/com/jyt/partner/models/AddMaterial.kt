package com.jyt.partner.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

// A partner adds a material to a run they hold, or to a design they own:
// either one from the catalog (`inventory_item_id`) or one from their own
// shelf that we don't list yet (`material`). Exactly one of the two is sent.
//
//   GET  /partners/inventory-items/raw-materials?q=&limit=&offset=
//   POST /partners/production-runs/:id/materials
//   POST /partners/designs/:id/materials

// MARK: Catalog search

/** The raw material behind a catalog row. Every field optional: one odd row
 *  must not stop the whole list from decoding. */
@Serializable
data class CatalogRawMaterial(
    val id: String? = null,
    val name: String? = null,
    val color: String? = null,
    @SerialName("unit_of_measure") val unitOfMeasure: String? = null,
    val composition: String? = null,
    val width: String? = null,
    val weight: String? = null,
    val grade: String? = null,
)

@Serializable
data class CatalogInventoryItem(
    val id: String? = null,
    val title: String? = null,
    val sku: String? = null,
)

/** One raw-material ↔ inventory-item link row. The partner's own local
 *  materials are included; other partners' are hidden by the server. */
@Serializable
data class CatalogMaterialRow(
    @SerialName("inventory_item_id") val inventoryItemId: String? = null,
    @SerialName("inventory_item") val inventoryItem: CatalogInventoryItem? = null,
    @SerialName("raw_materials") val rawMaterial: CatalogRawMaterial? = null,
) {
    /** The id to send; null only for a broken row (not offered). */
    val itemId: String? get() = (inventoryItemId ?: inventoryItem?.id)?.takeIf { it.isNotBlank() }

    val displayName: String
        get() = listOf(rawMaterial?.name, inventoryItem?.title, inventoryItem?.sku)
            .firstOrNull { !it.isNullOrBlank() } ?: "Material"

    /** "Indigo · 100% cotton · Meter" — whatever the row has. */
    val details: String
        get() = listOfNotNull(
            rawMaterial?.color,
            rawMaterial?.composition,
            rawMaterial?.unitOfMeasure,
            inventoryItem?.sku?.takeIf { it != displayName },
        ).map { it.trim() }.filter { it.isNotEmpty() }.joinToString(" · ")
}

@Serializable
data class CatalogMaterialListResponse(
    @SerialName("inventory_items") val inventoryItems: List<CatalogMaterialRow> = emptyList(),
    val count: Int = 0,
    val offset: Int = 0,
    val limit: Int = 0,
)

// MARK: Request

/** A material from the partner's own shelf. Only [name] is required; blank
 *  fields are left out (null), never sent as "". */
@Serializable
data class LocalMaterial(
    val name: String,
    val description: String? = null,
    val composition: String? = null,
    @SerialName("material_type") val materialType: String? = null,
    val color: String? = null,
    @SerialName("unit_of_measure") val unitOfMeasure: String? = null,
    val width: String? = null,
    val weight: String? = null,
    val grade: String? = null,
    val specifications: Map<String, String>? = null,
    /** The partner's price. Recorded as PENDING: it changes no cost or
     *  payment until an admin approves it. */
    @SerialName("price_per_unit") val pricePerUnit: Double? = null,
    /** Left out → the server's default (inr). */
    val currency: String? = null,
    @SerialName("quantity_on_hand") val quantityOnHand: Double? = null,
    val photos: List<String>? = null,
)

@Serializable
data class AddMaterialBody(
    @SerialName("inventory_item_id") val inventoryItemId: String? = null,
    val material: LocalMaterial? = null,
    /** A DECIMAL — metres of cloth are fractional (#2315). */
    @SerialName("planned_quantity") val plannedQuantity: Double? = null,
    val note: String? = null,
)

// MARK: Responses

/** Every field defaulted: the write has already landed when this decodes,
 *  so a surprise in the reply must not read as a failure (a retry would add
 *  the material twice). */
@Serializable
data class AddRunMaterialResponse(
    @SerialName("inventory_item_id") val inventoryItemId: String? = null,
    @SerialName("material_created") val materialCreated: Boolean = false,
    @SerialName("added_to_design") val addedToDesign: Boolean = false,
    @SerialName("added_to_run") val addedToRun: Boolean = false,
    val materials: List<RunMaterialAllocation>? = null,
    @SerialName("materials_constrained") val materialsConstrained: Boolean? = null,
)

@Serializable
data class AddDesignMaterialResponse(
    @SerialName("inventory_item_id") val inventoryItemId: String? = null,
    @SerialName("material_created") val materialCreated: Boolean = false,
    @SerialName("added_to_design") val addedToDesign: Boolean = false,
)

// MARK: Form → body

/** What the partner typed for their own material — raw text, as typed. */
data class LocalMaterialDraft(
    val name: String = "",
    val description: String = "",
    val composition: String = "",
    val materialType: String = "",
    val color: String = "",
    val unitOfMeasure: String = "",
    val width: String = "",
    val weight: String = "",
    val grade: String = "",
    /** Free key/value rows; a row with a blank key or value is skipped. */
    val specifications: List<Pair<String, String>> = emptyList(),
    val pricePerUnit: String = "",
    /** The currency the form showed beside the price. */
    val currency: String? = null,
    val quantityOnHand: String = "",
    val photos: List<String> = emptyList(),
)

sealed interface AddMaterialRequest {
    data class Ready(val body: AddMaterialBody) : AddMaterialRequest
    /** [message] is shown to the partner as is. */
    data class Invalid(val message: String) : AddMaterialRequest
}

object AddMaterialForm {
    /** The server's unit_of_measure values, in the order offered. */
    val UNITS = listOf("Meter", "Yard", "Kilogram", "Gram", "Piece", "Roll", "Other")

    /** Suggestions only; the field takes any text. */
    val MATERIAL_TYPES = listOf("Fabric", "Yarn", "Trim", "Thread", "Lining")

    const val NOTE_MAX = 500

    fun forCatalog(inventoryItemId: String?, plannedQuantity: String, note: String): AddMaterialRequest {
        val id = inventoryItemId?.trim()?.takeIf { it.isNotEmpty() }
            ?: return AddMaterialRequest.Invalid("Choose a material from the list.")
        return common(plannedQuantity, note) { qty, n ->
            AddMaterialBody(inventoryItemId = id, plannedQuantity = qty, note = n)
        }
    }

    fun forLocal(draft: LocalMaterialDraft, plannedQuantity: String, note: String): AddMaterialRequest {
        val name = draft.name.trim()
        if (name.isEmpty()) return AddMaterialRequest.Invalid("Give the material a name.")

        val price = when (val p = parseOptional(draft.pricePerUnit)) {
            Parsed.Blank -> null
            Parsed.Bad -> return AddMaterialRequest.Invalid("Enter the price as a number (0 or more).")
            is Parsed.Value -> if (p.v < 0) return AddMaterialRequest.Invalid("Enter the price as a number (0 or more).") else p.v
        }
        val onHand = when (val q = parseOptional(draft.quantityOnHand)) {
            Parsed.Blank -> null
            Parsed.Bad -> return AddMaterialRequest.Invalid("Enter how much you have as a number (0 or more).")
            is Parsed.Value -> if (q.v < 0) return AddMaterialRequest.Invalid("Enter how much you have as a number (0 or more).") else q.v
        }
        val unit = blankToNull(draft.unitOfMeasure)
        if (unit != null && unit !in UNITS) {
            return AddMaterialRequest.Invalid("Pick a unit from the list.")
        }
        val specs = draft.specifications
            .map { (k, v) -> k.trim() to v.trim() }
            .filter { (k, v) -> k.isNotEmpty() && v.isNotEmpty() }
            .toMap()
            .ifEmpty { null }

        val material = LocalMaterial(
            name = name,
            description = blankToNull(draft.description),
            composition = blankToNull(draft.composition),
            materialType = blankToNull(draft.materialType),
            color = blankToNull(draft.color),
            unitOfMeasure = unit,
            width = blankToNull(draft.width),
            weight = blankToNull(draft.weight),
            grade = blankToNull(draft.grade),
            specifications = specs,
            pricePerUnit = price,
            // A currency only matters next to a price.
            currency = price?.let { currencyCode(draft.currency)?.lowercase() },
            quantityOnHand = onHand,
            photos = draft.photos.map { it.trim() }.filter { it.isNotEmpty() }.ifEmpty { null },
        )
        return common(plannedQuantity, note) { qty, n ->
            AddMaterialBody(material = material, plannedQuantity = qty, note = n)
        }
    }

    private inline fun common(
        plannedQuantity: String,
        note: String,
        build: (Double?, String?) -> AddMaterialBody,
    ): AddMaterialRequest {
        val qty = when (val q = parseOptional(plannedQuantity)) {
            Parsed.Blank -> null
            Parsed.Bad -> return AddMaterialRequest.Invalid("Enter the quantity as a number, e.g. 2.5.")
            is Parsed.Value -> if (q.v <= 0) return AddMaterialRequest.Invalid("Quantity must be more than 0.") else q.v
        }
        val n = blankToNull(note)
        if (n != null && n.length > NOTE_MAX) {
            return AddMaterialRequest.Invalid("Keep the note under $NOTE_MAX letters.")
        }
        return AddMaterialRequest.Ready(build(qty, n))
    }

    private sealed interface Parsed {
        object Blank : Parsed
        object Bad : Parsed
        data class Value(val v: Double) : Parsed
    }

    /** "2,5" reads as 2.5 (a comma keyboard); blank is not an error. */
    private fun parseOptional(text: String): Parsed {
        val t = text.trim()
        if (t.isEmpty()) return Parsed.Blank
        val v = t.replace(',', '.').toDoubleOrNull()?.takeIf { it.isFinite() } ?: return Parsed.Bad
        return Parsed.Value(v)
    }

    private fun blankToNull(text: String): String? = text.trim().takeIf { it.isNotEmpty() }

    /** The line shown once the run add went through. */
    fun runConfirmation(response: AddRunMaterialResponse, priced: Boolean): String {
        val where = when {
            response.addedToRun -> "Added to this run."
            response.addedToDesign -> "Added to the design's materials for this run."
            else -> "This material is already on this run."
        }
        return if (response.materialCreated && priced) "$where Your price is sent for approval." else where
    }

    fun designConfirmation(response: AddDesignMaterialResponse, priced: Boolean): String {
        val where = if (response.addedToDesign) "Added to this design." else "This material is already on this design."
        return if (response.materialCreated && priced) "$where Your price is sent for approval." else where
    }
}
