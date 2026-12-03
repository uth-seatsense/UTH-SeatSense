package vn.edu.uth.seatsense.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MobileMockDataTest {
    @Test
    fun amenitiesForRoom_returnsFigmaTagsByRoomTypeAndCode() {
        val topic = MobileMockData.amenitiesForRoom("DEMO-CS1-TOPIC-01", "topic_room")
        assertTrue(topic.any { it.icon == MobileMockData.AmenityIconType.WIFI })
        assertTrue(topic.any { it.icon == MobileMockData.AmenityIconType.POWER })

        val quietFloor = MobileMockData.amenitiesForRoom("B301A-L2", "free_area")
        assertTrue(quietFloor.any { it.icon == MobileMockData.AmenityIconType.QUIET })
    }

    @Test
    fun cs3HourlyAiForecast_coversThreeStudyWindowsWithinValidPercents() {
        assertEquals(3, MobileMockData.cs3HourlyAiForecast.size)
        assertTrue(MobileMockData.cs3HourlyAiForecast.all { it.percent in 0..100 })
    }

    @Test
    fun topicRoomEquipmentAndExpectedCheckoutHint_behaveConsistently() {
        val tags = MobileMockData.topicRoomEquipmentTags("DEMO-CS1-TOPIC-01")
        assertTrue(tags.isNotEmpty())

        assertNull(MobileMockData.expectedCheckoutMockHint("free_area", 50, 50))
        assertNull(MobileMockData.expectedCheckoutMockHint("topic_room", 6, 12))
        assertNotNull(MobileMockData.expectedCheckoutMockHint("topic_room", 12, 12))
    }

    @Test
    fun backupPinAndAcademicMeta_areDeterministic() {
        val pinA = MobileMockData.backupPinSample(42)
        val pinB = MobileMockData.backupPinSample(42)
        assertEquals(pinA, pinB)
        assertEquals(6, pinA.length)
        assertTrue(pinA.all { it.isDigit() })

        val meta = MobileMockData.academicMetaForEmail("21510509213@ut.edu.vn")
        assertEquals("Chính quy", meta.programLabel)
        assertEquals("Khóa K21", meta.cohortLabel)
    }
}
