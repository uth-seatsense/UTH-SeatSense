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
}
