package com.trigenys.live.feature.onboarding

import com.trigenys.live.data.catalogue.Genre
import com.trigenys.live.data.catalogue.Languages
import com.trigenys.live.testing.InMemoryPreferencesRepository
import com.trigenys.live.testing.MainDispatcherRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class OnboardingViewModelTest {

    @get:Rule
    val main = MainDispatcherRule()

    private val prefs = InMemoryPreferencesRepository()
    private val vm = OnboardingViewModel(prefs)
    private val step get() = vm.state.value.step

    @Test
    fun `every genre then languages then consent`() {
        assertEquals(Genre.entries, vm.state.value.genres)
        vm.start()
        assertEquals(OnboardingStep.GENRES, step)
        Genre.entries.forEachIndexed { i, _ -> vm.decide(like = i % 2 == 0) }
        assertEquals(OnboardingStep.GENRES_DONE, step)
        assertEquals(0.5f, vm.state.value.progress)
        assertEquals(Genre.entries.filterIndexed { i, _ -> i % 2 == 0 }, vm.state.value.liked)

        vm.decide(true) // ignoré : plus de genre à juger
        assertEquals(Genre.entries.size, vm.state.value.decisions.size)

        vm.toLanguages()
        vm.toggleLanguage("en")
        assertEquals(setOf(Languages.DEFAULT, "en"), vm.state.value.languages)
        vm.toConsent()
        assertEquals(1f, vm.state.value.progress)
    }

    @Test
    fun `progress grows during the genres`() {
        vm.start()
        assertEquals(0f, vm.state.value.progress)
        vm.decide(true)
        assertEquals(0.5f / Genre.entries.size, vm.state.value.progress)
    }

    @Test
    fun `back undoes the last decision then returns to welcome`() {
        vm.start()
        vm.decide(true)
        assertTrue(vm.back())
        assertTrue(vm.state.value.decisions.isEmpty())
        assertEquals(OnboardingStep.GENRES, step)
        assertTrue(vm.back())
        assertEquals(OnboardingStep.WELCOME, step)
        assertFalse(vm.back())
    }

    @Test
    fun `skip keeps choices already made`() {
        vm.start()
        vm.decide(true)
        vm.skipGenres()
        assertEquals(OnboardingStep.LANGUAGES, step)
        assertEquals(listOf(Genre.entries.first()), vm.state.value.liked)
        assertTrue(vm.back())
        assertEquals(OnboardingStep.GENRES, step)
    }

    @Test
    fun `finish saves consent and choices once`() {
        vm.start()
        vm.decide(true)
        vm.skipGenres()
        vm.finish(telemetryConsent = false)
        vm.finish(telemetryConsent = true) // ignoré : déjà terminé

        with(prefs.current.value) {
            assertTrue(onboardingDone)
            assertEquals(false, telemetryConsent)
            assertEquals(setOf(Genre.entries.first().id), likedGenres)
            assertEquals(setOf(Languages.DEFAULT), languages)
        }
        assertTrue(vm.state.value.finished)
    }
}
