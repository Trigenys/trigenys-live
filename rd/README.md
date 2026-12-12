# R&D : simulateurs, modèle réseau, banc d'émulation

## Simulateurs (pas de 50 ms, segments de 4 s)

| Fichier | Contenu |
|---|---|
| `simulateur.py`, `simulateur_v2.py` | v1 et v2, moteur de base, traces synthétiques et norvégiennes |
| `simulateur_v3.py` | v3, traces cellulaires mahimahi |
| `simulateur_v4.py` | v4, note avec retard, découpage apprentissage / test, témoin équitable |
| `simulateur_v5.py` | relais de proximité (rejeté) |
| `simulateur_v6.py` | **v6 retenue**, démarrage lent TCP, remplacement de segments |
| `simulateur_v7_plafond.py` | oracles clairvoyants (plafonds) |
| `simulateur_v8_predicteurs.py`, `simulateur_v81.py` | prédicteurs et planificateur (rejetés) |
| `modele_reseau.py` | modèle réseau corrigé et calibré sur le banc (`Conn2`), pertes (Mathis), évaluation en boucle fermée |

Pour utiliser le modèle corrigé dans la v6 :

```python
import functools, simulateur_v6 as V6, modele_reseau as M
M.LOSS, M.CC, M.RTT = 0.02, "bbr", 0.25          # conditions ; par défaut : sans pertes, 150 ms
V6.RTT = M.RTT
V6.Conn = functools.partial(M.Conn2, "tcp")        # ou "quic"
```

## Données

- `traces_reelles/` : 142 trajets HSDPA en Norvège (Riiser et al., Simula, 2013), dans la version publiée avec Pensieve (Mao et al., SIGCOMM 2017). Débit par seconde.
- Journaux `netlogger` de l'appli Android (`netlog-NNNNNN.tsv`) : une ligne par fenêtre de 100 ms, `t_s mbit_s octets actif_s ttfb_ms coupure_s reseau signal_dbm`, précédée d'un en-tête `# netlogger v1`. `real_trace()` les lit directement : seules les deux premières colonnes servent, moyennées par seconde. `mbit_s` est le débit sur le temps où un transfert était ouvert ; une fenêtre sans transfert (`actif_s` = 0) reprend le dernier débit mesuré.
- `traces_cellulaires/` : 4 trajets en voiture aux États-Unis (Winstein et al., NSDI 2013), format mahimahi. Voir le README du dossier.

## Résultats

`resultats/` contient les tableaux de chaque test cité dans `docs/algorithme/DECISIONS.md`, par exemple `resultats_v6_test.csv`, `plafonds_v7.csv`, `predicteurs_v8.csv`, `banc_afrique_bbr.csv` et `boucle_fermee_afrique.csv`.

## Banc d'émulation (`emu/`)

Deux espaces réseau Linux isolés, reliés par un pont Python (`netemu.py`) qui applique une trace seconde par seconde, un délai, une file de 150 paquets et des pertes aléatoires. De part et d'autre tournent le vrai TCP de Linux (HTTPS) et QUIC / HTTP/3 (aioquic). Le client (`client.py`) rejoue les téléchargements de la v6 comme ExoPlayer, avec un délai d'expiration de 8 s.

```bash
sudo apt install iproute2 ethtool openssl && pip install aioquic numpy scipy
./emu/certificat.sh                 # certificat de test (jamais versionné)
python3 emu/preparer.py             # 16 traces, calendriers de la v6
sudo ./emu/lancer.sh                # 150 ms, sans pertes : ~45 min
sudo ./emu/lancer_afrique.sh        # 250 ms, 2 % de pertes
sudo ./emu/lancer_bbr.sh            # idem, TCP-BBR
python3 emu/analyse_banc.py
```

Le banc a besoin des droits administrateur (espaces réseau et sockets brutes). Il fonctionne sans le module netem : le délai est appliqué par le pont lui-même.
