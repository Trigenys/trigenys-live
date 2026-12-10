package com.trigenys.live.update

import java.io.File
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class UpdateTest {
    private val sha = "a".repeat(64)
    private fun json(url: String = "https://x.test/p.apk", s: String = sha, code: Int = 5) =
        """{"versionCode":$code,"versionName":"0.5.0","apkUrl":"$url","sha256":"$s","notes":"n"}"""

    @Test
    fun parsesValidManifest() {
        val i = parseManifest(json())
        assertEquals(5, i.versionCode)
        assertEquals("0.5.0", i.versionName)
    }

    @Test
    fun rejectsNonHttpsShortHashAndGarbage() {
        assertThrows(IOException::class.java) { parseManifest(json(url = "http://x.test/p.apk")) }
        assertThrows(IOException::class.java) { parseManifest(json(s = "abc")) }
        assertThrows(IOException::class.java) { parseManifest(json(code = 0)) }
        assertThrows(IOException::class.java) { parseManifest("pas du json") }
    }

    @Test
    fun hashesFileContent() {
        val f = File.createTempFile("apk", ".bin").apply { writeText("abc"); deleteOnExit() }
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", sha256Hex(f))
    }
}
