package vn.edu.uth.seatsense.data

import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class SeatSenseApiParseTest {
    private lateinit var server: LocalHttpTestServer
    private lateinit var baseUrl: String

    @Before
    fun setUp() {
        server = LocalHttpTestServer()
        server.start()
        baseUrl = "http://127.0.0.1:${server.port}/api/v1/"
    }

    @After
    fun tearDown() {
        server.stop()
    }

    @Test
    fun availability_parsesBusySlotsAndEmptyList() = runBlocking {
        server.route("/api/v1/rooms/1/availability") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 1,
                  "date": "2026-12-05",
                  "busy_slots": [
                    {"starts_at": "2026-12-05T02:15:00Z", "ends_at": "2026-12-05T04:45:00Z"},
                    {"starts_at": "2026-12-05T06:45:00Z", "ends_at": "2026-12-05T09:15:00Z"}
                  ]
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/rooms/7/availability") {
            TestHttpResponse(
                200,
                """{"room_id":7,"date":"2026-12-05","busy_slots":[]}"""
                    .toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)
        val busy = client.availability(roomId = 1, date = "2026-12-05")
        assertEquals(2, busy.size)
        assertEquals("2026-12-05T02:15:00Z", busy[0].startsAt)
        assertEquals("2026-12-05T09:15:00Z", busy[1].endsAt)

        assertTrue(client.availability(roomId = 7, date = "2026-12-05").isEmpty())
    }

    @Test
    fun occupancy_parsesFourStatusesAndOverCapacity() = runBlocking {
        server.route("/api/v1/occupancy/rooms/1/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 1,
                  "estimated_occupancy": 15,
                  "available_seats": 0,
                  "over_capacity": true,
                  "data_status": "fresh",
                  "crowd_level": "high"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/occupancy/rooms/2/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 2,
                  "estimated_occupancy": 42,
                  "available_seats": 18,
                  "over_capacity": false,
                  "data_status": "stale",
                  "crowd_level": "medium"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/occupancy/rooms/3/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 3,
                  "estimated_occupancy": 30,
                  "available_seats": 70,
                  "over_capacity": false,
                  "data_status": "offline",
                  "crowd_level": "low"
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }
        server.route("/api/v1/occupancy/rooms/7/latest") {
            TestHttpResponse(
                200,
                """
                {
                  "room_id": 7,
                  "estimated_occupancy": null,
                  "available_seats": null,
                  "over_capacity": null,
                  "data_status": "insufficient",
                  "crowd_level": null
                }
                """.trimIndent().toByteArray(Charsets.UTF_8),
            )
        }

        val client = ApiClient(InMemoryTokenStore("secret_token"), baseUrl)

        val fresh = client.occupancy(1)
        assertEquals("fresh", fresh.dataStatus)
        assertEquals("high", fresh.crowdLevel)
        assertEquals(0, fresh.availableSeats)
        assertTrue(fresh.overCapacity == true)
        assertEquals(15, fresh.currentCount)

        val stale = client.occupancy(2)
        assertEquals("stale", stale.dataStatus)
        assertEquals("medium", stale.crowdLevel)
        assertEquals(18, stale.availableSeats)
        assertFalse(stale.overCapacity == true)

        val offline = client.occupancy(3)
        assertEquals("offline", offline.dataStatus)
        assertEquals("offline", offline.occupancyStatus)
        assertFalse(offline.overCapacity == true)

        val insufficient = client.occupancy(7)
        assertEquals("insufficient", insufficient.dataStatus)
        assertNull(insufficient.currentCount)
        assertNull(insufficient.availableSeats)
        assertNull(insufficient.overCapacity)
    }
}
