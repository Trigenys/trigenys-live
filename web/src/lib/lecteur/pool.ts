export const HEALTH_GLOBAL_LIMIT = 32;
const HEALTH_PER_ORIGIN_LIMIT = 4;

/** Bounded pool: at most `globalLimit` in flight overall and `perOrigin` per upstream host. No batch barrier. */
export async function runPool<T, R>(items: T[], key: (item: T) => string, worker: (item: T) => Promise<R>,
  onDone?: (done: number) => void, globalLimit = HEALTH_GLOBAL_LIMIT, perOrigin = HEALTH_PER_ORIGIN_LIMIT): Promise<R[]> {
  const results = new Array<R>(items.length);
  const inFlight = new Map<string, number>();
  const queue = items.map((_, i) => i);
  let done = 0;
  let active = 0;
  return new Promise((resolve) => {
    const pump = () => {
      if (done === items.length) return resolve(results);
      for (let q = 0; q < queue.length && active < globalLimit; ) {
        const i = queue[q];
        const k = key(items[i]);
        if ((inFlight.get(k) ?? 0) >= perOrigin) { q++; continue; }
        queue.splice(q, 1);
        inFlight.set(k, (inFlight.get(k) ?? 0) + 1);
        active++;
        worker(items[i]).then((r) => { results[i] = r; }, () => {}).finally(() => {
          inFlight.set(k, inFlight.get(k)! - 1);
          active--;
          done++; // hors de l'appel optionnel : sans onDone, son argument ne serait jamais évalué
          onDone?.(done);
          pump();
        });
      }
    };
    if (items.length === 0) resolve(results); else pump();
  });
}
