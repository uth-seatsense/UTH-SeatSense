package vn.edu.uth.seatsense.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import vn.edu.uth.seatsense.data.CampusOccupancySummary
import vn.edu.uth.seatsense.data.Room
import vn.edu.uth.seatsense.data.RoomOccupancyStatusItem
import vn.edu.uth.seatsense.data.RoomOccupancyStatusOverview

class HomeOccupancyHelperTest {
    @Test
    fun summarizeCampus_ignoresUnmonitoredTopicRoomsWhenCameraAreasAreFresh() {
        val rooms = listOf(
            Room(id = 5, code = "PCD1", name = "Phòng chuyên đề 1", roomType = "topic_room", capacity = 12, campusCode = "CS1"),
            Room(id = 1, code = "B301A-L1", name = "Khu tự học tầng dưới", roomType = "free_area", capacity = 60, campusCode = "CS1"),
            Room(id = 8, code = "B301A-L2", name = "Khu tự học tầng trên", roomType = "free_area", capacity = 60, campusCode = "CS1"),
        )
        val statusOverview = RoomOccupancyStatusOverview(
            rooms = listOf(
                RoomOccupancyStatusItem(
                    roomId = 1, roomCode = "B301A-L1", roomName = "Khu tự học tầng dưới",
                    campusCode = "CS1", campusName = "Cơ sở 1", capacity = 60, capacityConfirmed = true,
                    currentCount = 12, availableSeats = 48, overCapacity = false,
                    updatedAt = "2026-12-09T03:52:37Z", isStale = false,
                    occupancyStatus = "fresh", crowdLevel = "low", dataStatus = "fresh",
                ),
                RoomOccupancyStatusItem(
                    roomId = 8, roomCode = "B301A-L2", roomName = "Khu tự học tầng trên",
                    campusCode = "CS1", campusName = "Cơ sở 1", capacity = 60, capacityConfirmed = true,
                    currentCount = 18, availableSeats = 42, overCapacity = false,
                    updatedAt = "2026-12-09T03:52:40Z", isStale = false,
                    occupancyStatus = "fresh", crowdLevel = "low", dataStatus = "fresh",
                ),
                RoomOccupancyStatusItem(
                    roomId = 5, roomCode = "PCD1", roomName = "Phòng chuyên đề 1",
                    campusCode = "CS1", campusName = "Cơ sở 1", capacity = 12, capacityConfirmed = false,
                    currentCount = null, availableSeats = null, overCapacity = null,
                    updatedAt = null, isStale = false,
                    occupancyStatus = "insufficient", crowdLevel = null, dataStatus = "insufficient",
                ),
            ),
            totalRooms = 3,
            webLoggedInCount = 4,
            totalPeopleInRooms = null,
            updatedAt = "2026-12-09T03:52:40Z",
        )
        val backendCampusSummary = CampusOccupancySummary(
            currentCount = null,
            updatedAt = "2026-12-09T03:52:40Z",
            location = "Cơ sở 1",
            webLoggedInCount = 4,
            activeRoomCount = 2,
            dataStatus = "insufficient",
        )

        val ordered = HomeOccupancyHelper.buildRoomsForCampus(rooms, "CS1", statusOverview)
        assertEquals(listOf("B301A-L1", "B301A-L2", "PCD1"), ordered.map { it.code })

        val summary = HomeOccupancyHelper.summarizeCampus(ordered, backendCampusSummary, statusOverview)
        assertEquals("fresh", summary.sensorStatus)
        assertEquals(120, summary.totalCapacity)
        assertEquals(30, summary.totalPresent)
        assertEquals(90, summary.totalAvailable)
        assertEquals(2, summary.freshMonitoredAreas)
        assertEquals(2, summary.totalMonitoredAreas)
        assertFalse(summary.overCapacity)
    }

    @Test
    fun summarizeCampus_surfacesPartialLiveCamera_andKeepsStaleOfflineOfficialCountsNull() {
        val freshRoom = HomeRoomUiItem(
            id = 1, code = "B301A-L1", name = "Lầu 1", roomType = "free_area", campusCode = "CS1",
            building = "B301A", location = null, capacity = 60, currentCount = 5, availableSeats = 55,
            overCapacity = false, updatedAt = "2026-12-09T03:52:37Z", isStale = false,
            occupancyStatus = "fresh", recordedAt = "2026-12-09T03:52:36Z",
        )
        val offlineRoom = HomeRoomUiItem(
            id = 8, code = "B301A-L2", name = "Lầu 2", roomType = "free_area", campusCode = "CS1",
            building = "B301A", location = null, capacity = 60, currentCount = 2, availableSeats = 58,
            overCapacity = false, updatedAt = "2026-12-09T02:37:54Z", isStale = true,
            occupancyStatus = "offline", recordedAt = "2026-12-09T02:37:54Z",
        )

        val partial = HomeOccupancyHelper.summarizeCampus(listOf(freshRoom, offlineRoom), null, null)
        assertEquals("fresh", partial.sensorStatus)
        assertEquals(60, partial.totalCapacity)
        assertEquals(5, partial.totalPresent)
        assertEquals(55, partial.totalAvailable)
        assertEquals(1, partial.freshMonitoredAreas)
        assertEquals(2, partial.totalMonitoredAreas)

        val staleRoom = freshRoom.copy(occupancyStatus = "stale", isStale = true, currentCount = 1)
        val staleSummary = HomeOccupancyHelper.summarizeCampus(listOf(staleRoom, offlineRoom), null, null)
        assertEquals("stale", staleSummary.sensorStatus)
        assertNull(staleSummary.totalPresent)
        assertNull(staleSummary.totalAvailable)
        assertEquals(3, staleSummary.lastRecordedPresent)
        assertTrue(staleSummary.totalCapacity == 120)
    }

    @Test
    fun summarizeCampus_includesConfirmed142SeatCs1AndSeparatesBookingTopicRooms() {
        val rooms = listOf(
            Room(id = 1, code = "B301A-L1", name = "Khu tự học tầng dưới", roomType = "free_area", capacity = 60, campusCode = "CS1"),
            Room(id = 2, code = "B301A-L2", name = "Khu tự học tầng trên", roomType = "free_area", capacity = 60, campusCode = "CS1"),
            Room(id = 5, code = "PCD1", name = "Phòng chuyên đề 1", roomType = "topic_room", capacity = 12, campusCode = "CS1"),
            Room(id = 6, code = "PCD2", name = "Phòng chuyên đề 2", roomType = "topic_room", capacity = 10, campusCode = "CS1"),
            Room(id = 9, code = "NEW-CS1", name = "Phòng chờ duyệt", roomType = "free_area", capacity = 30, campusCode = "CS1", capacityConfirmed = false),
        )
        val baselineOverview = RoomOccupancyStatusOverview(
            rooms = listOf(
                RoomOccupancyStatusItem(
                    roomId = 1, roomCode = "B301A-L1", roomName = "Lầu 1",
                    campusCode = "CS1", campusName = "CS1", capacity = 60, capacityConfirmed = true,
                    currentCount = 0, availableSeats = 60, overCapacity = false,
                    updatedAt = null, isStale = false, occupancyStatus = "insufficient",
                    dataStatus = "insufficient", roomType = "free_area", countSource = "cv",
                ),
                RoomOccupancyStatusItem(
                    roomId = 2, roomCode = "B301A-L2", roomName = "Lầu 2",
                    campusCode = "CS1", campusName = "CS1", capacity = 60, capacityConfirmed = true,
                    currentCount = 0, availableSeats = 60, overCapacity = false,
                    updatedAt = null, isStale = false, occupancyStatus = "insufficient",
                    dataStatus = "insufficient", roomType = "free_area", countSource = "cv",
                ),
                RoomOccupancyStatusItem(
                    roomId = 5, roomCode = "PCD1", roomName = "PCD1",
                    campusCode = "CS1", campusName = "CS1", capacity = 12, capacityConfirmed = true,
                    currentCount = 0, availableSeats = 12, overCapacity = false,
                    updatedAt = "2026-12-10T08:00:00Z", isStale = false, occupancyStatus = "fresh",
                    dataStatus = "fresh", roomType = "topic_room", countSource = "booking",
                    bookingStatus = "available",
                ),
                RoomOccupancyStatusItem(
                    roomId = 6, roomCode = "PCD2", roomName = "PCD2",
                    campusCode = "CS1", campusName = "CS1", capacity = 10, capacityConfirmed = true,
                    currentCount = 0, availableSeats = 10, overCapacity = false,
                    updatedAt = "2026-12-10T08:00:00Z", isStale = false, occupancyStatus = "fresh",
                    dataStatus = "fresh", roomType = "topic_room", countSource = "booking",
                    bookingStatus = "available",
                ),
                RoomOccupancyStatusItem(
                    roomId = 9, roomCode = "NEW-CS1", roomName = "Phòng chờ duyệt",
                    campusCode = "CS1", campusName = "CS1", capacity = 30, capacityConfirmed = false,
                    currentCount = null, availableSeats = null, overCapacity = null,
                    updatedAt = null, isStale = false, occupancyStatus = "insufficient",
                    dataStatus = "insufficient", roomType = "free_area", countSource = "cv",
                ),
            ),
            totalRooms = 5,
            webLoggedInCount = 2,
            totalPeopleInRooms = 0,
            updatedAt = "2026-12-10T08:00:00Z",
        )

        val freshTopicSummaryFromCurrentEndpoint = CampusOccupancySummary(
            currentCount = 0,
            updatedAt = "2026-12-10T08:00:00Z",
            location = "Cơ sở 1",
            webLoggedInCount = 2,
            activeRoomCount = 2,
            dataStatus = "fresh",
        )
        val baselineItems = HomeOccupancyHelper.buildRoomsForCampus(rooms, "CS1", baselineOverview)
        val baselineSummary = HomeOccupancyHelper.summarizeCampus(
            baselineItems,
            freshTopicSummaryFromCurrentEndpoint,
            baselineOverview,
        )
        assertEquals("insufficient", baselineSummary.sensorStatus)
        assertEquals(142, baselineSummary.totalCapacity)
        assertEquals(0, baselineSummary.totalPresent)
        assertEquals(142, baselineSummary.totalAvailable)
        assertEquals(0, baselineSummary.freshMonitoredAreas)
        assertEquals(2, baselineSummary.totalMonitoredAreas)

        // Filter out unconfirmed NEW-CS1 from camera list check + verify live CV + in_use topic booking.
        val confirmedOnlyRooms = rooms.filter { it.capacityConfirmed }
        val liveOverview = baselineOverview.copy(
            rooms = baselineOverview.rooms.filter { it.capacityConfirmed }.map { item ->
                when (item.roomCode) {
                    "B301A-L1" -> item.copy(
                        currentCount = 15, availableSeats = 45, occupancyStatus = "fresh", dataStatus = "fresh",
                        updatedAt = "2026-12-10T08:05:00Z", recordedAt = "2026-12-10T08:05:00Z",
                    )
                    "PCD1" -> item.copy(
                        currentCount = 8, availableSeats = 0, bookingStatus = "in_use",
                        activeBookingEndsAt = "2026-12-10T09:30:00Z",
                    )
                    else -> item
                }
            },
        )
        val liveItems = HomeOccupancyHelper.buildRoomsForCampus(confirmedOnlyRooms, "CS1", liveOverview)
        val liveSummary = HomeOccupancyHelper.summarizeCampus(liveItems, null, liveOverview)
        assertEquals("fresh", liveSummary.sensorStatus)
        assertEquals(142, liveSummary.totalCapacity)
        assertEquals(23, liveSummary.totalPresent)
        assertEquals(115, liveSummary.totalAvailable)
        assertEquals(1, liveSummary.freshMonitoredAreas)
        assertEquals(2, liveSummary.totalMonitoredAreas)
    }
}
