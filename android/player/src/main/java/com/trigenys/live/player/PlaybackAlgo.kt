package com.trigenys.live.player

/** Interrupteur de l'algorithme de lecture. [ExoDefault] est le comportement par défaut et le bras témoin de l'A/B. */
enum class PlaybackAlgo { ExoDefault, V6 }

/** Délai de connexion et de lecture HTTP de l'algorithme v6 (ms), du cahier de l'algorithme. */
const val V6_HTTP_TIMEOUT_MS = 8000
