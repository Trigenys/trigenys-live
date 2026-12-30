// Retard volontaire sur le direct : plus de réserve devant la lecture, donc moins de coupures.

export interface FenetreDirect {
  /** Durée totale de la playlist, en secondes. */
  totalduration: number;
  targetduration: number;
  /** HOLD-BACK annoncé par le diffuseur (0 si absent). */
  holdBack?: number;
}

const SEGMENTS_DE_RETARD = 6;
const RETARD_MAX_S = 30;
/** Marge avant le plus ancien segment : au bord de la fenêtre, il expire pendant qu'on le charge. */
const SEGMENTS_DE_MARGE = 2;
/** Valeur par défaut de hls.js (`liveSyncDurationCount`). */
const SEGMENTS_PAR_DEFAUT = 3;

/** Retard cible en secondes, ou `null` si l'historique est trop court pour faire mieux que hls.js. */
export function retardDirect({ totalduration, targetduration, holdBack = 0 }: FenetreDirect): number | null {
  if (!(targetduration > 0) || !(totalduration > 0)) return null;
  const cible = Math.min(
    SEGMENTS_DE_RETARD * targetduration, RETARD_MAX_S, totalduration - SEGMENTS_DE_MARGE * targetduration,
  );
  return cible > Math.max(SEGMENTS_PAR_DEFAUT * targetduration, holdBack) ? cible : null;
}
