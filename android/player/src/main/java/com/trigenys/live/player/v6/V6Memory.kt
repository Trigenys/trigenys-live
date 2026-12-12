package com.trigenys.live.player.v6

import com.trigenys.live.elastique.Coupure
import com.trigenys.live.elastique.Memoire

/** Format texte de la mémoire stockée : `cible;poids:durée,poids:durée`. Une entrée illisible est ignorée (null). */
object MemoireCodec {
    fun encode(m: Memoire): String = "${m.target};" + m.gaps.joinToString(",") { "${it.poids}:${it.duree}" }

    fun decode(s: String?): Memoire? = runCatching {
        val (target, gaps) = s!!.split(";", limit = 2)
        Memoire(
            target.toDouble().also { require(it.isFinite() && it >= 0) },
            gaps.split(",").filter { it.isNotEmpty() }.map { g ->
                val (p, d) = g.split(":").map { it.toDouble() }
                require(p.isFinite() && d.isFinite() && p >= 0 && d >= 0)
                Coupure(p, d)
            },
        )
    }.getOrNull()
}

/** Mémoire à donner à un nouveau lecteur ; `reprise` : même session réseau, les poids ne sont pas divisés par 2. */
data class MemoireDepart(val memoire: Memoire?, val reprise: Boolean)

/**
 * Session réseau du processus : la mémoire lue sur disque ouvre une session (poids divisés par 2 par le cœur) ;
 * les lecteurs suivants sur le même réseau reprennent la mémoire laissée par le précédent, sans division.
 * Une nouvelle session commence au démarrage de l'appli ou au changement de réseau.
 */
class V6MemorySession {
    private var key: String? = null
    private var depart = MemoireDepart(null, false)

    @Synchronized
    fun open(networkKey: String, fromDisk: () -> Memoire?): MemoireDepart {
        if (networkKey != key) {
            key = networkKey
            depart = MemoireDepart(fromDisk(), reprise = false)
        }
        return depart
    }

    /** Fin d'un lecteur : garde sa mémoire si le réseau n'a pas changé depuis son ouverture ; vrai s'il faut l'enregistrer. */
    @Synchronized
    fun close(openedKey: String, currentKey: String, out: Memoire): Boolean {
        if (openedKey != currentKey) return false // appris sur deux réseaux : ne pas polluer l'un ou l'autre
        key = currentKey
        depart = MemoireDepart(out, reprise = true)
        return true
    }
}
