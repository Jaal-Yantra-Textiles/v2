package com.jyt.partner.models

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant
import java.time.ZoneOffset

/** #3041 — a "Waiting on you" row opens straight onto the thing to do. */
class AskRoutingTest {
    private fun ask(screen: String, id: String?, web: String = "/x") =
        PartnerAsk(id = "k:$id", kind = "k", title = "t", webPath = web, app = AskApp(screen, id))

    @Test
    fun eachScreenOpensItsOwnPage() {
        assertEquals(AppTarget.Run("r1"), AskRouting.forAsk(ask("run", "r1")))
        assertEquals(AppTarget.Task("t1"), AskRouting.forAsk(ask("task", "t1")))
        assertEquals(AppTarget.Enquiry("e1"), AskRouting.forAsk(ask("enquiry", "e1")))
        assertEquals(AppTarget.IncomingDelivery("d1"), AskRouting.forAsk(ask("incoming_delivery", "d1")))
    }

    @Test
    fun noAppScreenFallsBackToThePortalPage() {
        assertEquals(AppTarget.Web("/inquiries/i1"), AskRouting.forAsk(ask("inquiry", "i1", "/inquiries/i1")))
        assertEquals(
            AppTarget.Web("/orders/incoming/materials/m1/receive"),
            AskRouting.forAsk(ask("incoming_material", "m1", "/orders/incoming/materials/m1/receive")),
        )
        assertEquals(AppTarget.Web("/orders/purchases"), AskRouting.forAsk(ask("web", null, "/orders/purchases")))
        // A screen a newer server names that this build doesn't know.
        assertEquals(AppTarget.Web("/new"), AskRouting.forAsk(ask("hologram", "h1", "/new")))
        assertEquals("https://partner.jaalyantra.com/tasks/t1", AskRouting.webUrl("/tasks/t1"))
    }

    @Test
    fun whenLabelReadsPlainly() {
        val now = Instant.parse("2026-12-28T12:00:00Z")
        fun w(due: String?, age: Int?) =
            AskRouting.whenLabel(PartnerAsk(id = "a", kind = "k", title = "t", dueAt = due, ageDays = age), now, ZoneOffset.UTC)
        assertEquals("Overdue", w("2026-12-27T00:00:00Z", 2))
        assertEquals("Due 5 Jan", w("2027-01-05T00:00:00Z", 2))
        assertEquals("Today", w(null, 0))
        assertEquals("1 day", w(null, 1))
        assertEquals("4 days", w(null, 4))
        assertNull(w(null, null))
        assertEquals("3 things need you", AskRouting.countLine(3))
        assertNull(AskRouting.countLine(0))
    }

    @Test
    fun decodesTheServerShapeAndABellRowRoutesByItsKeys() {
        val json = Json { ignoreUnknownKeys = true; explicitNulls = false; coerceInputValues = true }
        val asks = json.decodeFromString(
            PartnerAsksResponse.serializer(),
            """{"asks":[{"id":"run_to_accept:r1","kind":"run_to_accept","title":"Accept a job","line":"6 pieces","priority":"high",
               "since":"2026-12-27T00:00:00Z","due_at":null,"age_days":1,"resource_type":"production_run","resource_id":"r1",
               "related":{},"web_path":"/production-runs/r1","app":{"screen":"run","id":"r1"}}],"count":1,"partial":[]}""",
        )
        assertEquals(AppTarget.Run("r1"), AskRouting.forAsk(asks.asks.single()))

        val bell = json.decodeFromString(
            PartnerNotificationListResponse.serializer(),
            """{"notifications":[{"id":"n1","trigger_type":"task_assigned","resource_type":"task","resource_id":"t9",
               "data":{"title":"New task","description":"Upload photos","url":"/tasks/t9"},"created_at":"2026-12-28T00:00:00Z","is_unread":true}],
               "count":1,"offset":0,"limit":30,"last_seen_at":"2026-12-01T00:00:00Z"}""",
        ).notifications.single()
        assertEquals("New task", bell.title)
        assertEquals("Upload photos", bell.description)
        assertEquals(AppTarget.Task("t9"), AskRouting.forKeys(bell::key))
    }
}
