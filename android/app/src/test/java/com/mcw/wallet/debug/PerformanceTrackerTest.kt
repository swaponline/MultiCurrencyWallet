package com.mcw.wallet.debug

import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class PerformanceTrackerTest {
    @Before
    @After
    fun clearEntries() {
        PerformanceTracker.clear()
    }

    @Test
    fun successfulOperationReturnsItsResultOnTheJvm() = runTest {
        val result = trackPerf("balance") { 42 }
        assertEquals(42, result)

        val entry = PerformanceTracker.getAll().single()
        assertEquals("balance", entry.operation)
        assertTrue(entry.success)
        assertTrue(entry.durationMs >= 0)
    }

    @Test
    fun failedOperationPropagatesTheOriginalException() = runTest {
        val failure = IllegalStateException("offline")
        val result = runCatching { trackPerf<Unit>("balance") { throw failure } }
        assertSame(failure, result.exceptionOrNull())
        assertFalse(PerformanceTracker.getAll().single().success)
    }
}
