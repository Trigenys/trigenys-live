package com.trigenys.live.feature.feed

import android.view.OrientationEventListener
import org.junit.Assert.assertEquals
import org.junit.Test

class OrientationTest {
    @Test
    fun heldLandscapeReadsSensorAngleWithDeadZones() {
        assertEquals(false, heldLandscape(0))
        assertEquals(false, heldLandscape(350))
        assertEquals(true, heldLandscape(90))
        assertEquals(true, heldLandscape(270))
        assertEquals(null, heldLandscape(45))
        assertEquals(null, heldLandscape(180))
        assertEquals(null, heldLandscape(OrientationEventListener.ORIENTATION_UNKNOWN))
    }
}
