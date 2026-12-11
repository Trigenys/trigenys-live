import { test } from "node:test";
import assert from "node:assert/strict";
import { algoDepuisUrl, bufferAhead, niveauPour, preparerV6, type HlsClass, type HlsLike } from "./hlsv6.ts";

const H: HlsClass = {
  Events: { MANIFEST_PARSED: "m", LEVELS_UPDATED: "l", FRAG_BUFFERED: "f", ERROR: "e" },
  ErrorDetails: { BUFFER_STALLED_ERROR: "bufferStalledError" },
};

function fauxHls(bitrates: number[]) {
  const handlers: Record<string, ((e: string, d: any) => void)[]> = {};
  const hls: HlsLike & { emit(ev: string, d: any): void } = {
    levels: bitrates.map((bitrate) => ({ bitrate })),
    latency: 0,
    targetLatency: null,
    on(ev, cb) { (handlers[ev] ??= []).push(cb); },
    emit(ev, d) { for (const h of handlers[ev] ?? []) h(ev, d); },
  };
  return hls;
}

test("interrupteur : v6 seulement avec ?algo=v6", () => {
  assert.equal(algoDepuisUrl(""), "default");
  assert.equal(algoDepuisUrl("?algo=v5"), "default");
  assert.equal(algoDepuisUrl("?x=1&algo=v6"), "v6");
});

test("niveau hls.js pour un palier en kbit/s", () => {
  const levels = [{ bitrate: 365_000 }, { bitrate: 730_400 }, { bitrate: 2_000_000 }];
  assert.equal(niveauPour(levels, 730), 1);
  assert.equal(niveauPour(levels, 999), -1);
});

test("tampon devant la tête de lecture", () => {
  const ranges = [[0, 5], [10, 30]];
  const v = (t: number) => ({ currentTime: t, buffered: { length: 2, start: (i: number) => ranges[i][0], end: (i: number) => ranges[i][1] } });
  assert.equal(bufferAhead(v(12)), 18);
  assert.equal(bufferAhead(v(7)), 0);
});

test("config v6 : lowLatencyMode off, vitesse hls.js neutralisée, ABR du cœur", () => {
  const p = preparerV6(H, { capKbps: 730 });
  assert.equal(p.config.lowLatencyMode, false);
  assert.equal(p.config.maxLiveSyncPlaybackRate, 1);
  assert.ok(p.config.liveSyncDuration >= 12);
  const hls = fauxHls([365_000, 730_000, 2_000_000]);
  const abr = new p.config.abrController(hls);
  hls.emit("m", {});
  // sans vidéo ni mesure : le cœur part du palier le plus bas
  p.setCap(730);
  const video = { currentTime: 0, buffered: { length: 0, start: () => 0, end: () => 0 }, paused: true, playbackRate: 1 } as unknown as HTMLMediaElement;
  p.attach(hls, video);
  hls.emit("m", {});
  assert.equal(abr.nextAutoLevel, 0);
  abr.nextAutoLevel = 2; // choix manuel respecté
  assert.equal(abr.nextAutoLevel, 2);
  p.destroy();
});

test("chargeur en flux : octets assemblés, stats remplies, débit observé avec l'écart flux/repli", async () => {
  const realFetch = globalThis.fetch;
  const chunks = [new Uint8Array(10_000).fill(1), new Uint8Array(10_000).fill(2), new Uint8Array(10_000).fill(3)];
  globalThis.fetch = (async () => {
    let i = 0;
    const body = new ReadableStream<Uint8Array>({
      async pull(c) {
        await new Promise((r) => setTimeout(r, 80));
        if (i < chunks.length) c.enqueue(chunks[i++]);
        else c.close();
      },
    });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
  try {
    const ecarts: { flux: number; repli: number }[] = [];
    const p = preparerV6(H, { onEcart: (e) => ecarts.push(e) });
    const loader = new p.config.fLoader({});
    const res = await new Promise<{ data: ArrayBuffer; stats: any }>((resolve, reject) => {
      loader.load(
        { url: "http://x/seg.ts", responseType: "arraybuffer", frag: { type: "main" } },
        { timeout: 10_000 },
        {
          onSuccess: (r, s) => resolve({ data: r.data, stats: s }),
          onError: (e) => reject(new Error(e.text)),
          onTimeout: () => reject(new Error("timeout")),
        },
      );
    });
    const bytes = new Uint8Array(res.data);
    assert.equal(bytes.length, 30_000);
    assert.equal(bytes[0], 1);
    assert.equal(bytes[29_999], 3);
    assert.equal(res.stats.loaded, 30_000);
    assert.equal(res.stats.chunkCount, 3);
    assert.ok(res.stats.loading.end >= res.stats.loading.first && res.stats.loading.first > 0);
    assert.equal(ecarts.length, 1);
    // segment d'init : pas de débit observé
    await new Promise<void>((resolve, reject) => loader.load(
      { url: "http://x/init.mp4", responseType: "arraybuffer", frag: { type: "main", sn: "initSegment" } },
      { timeout: 10_000 },
      { onSuccess: () => resolve(), onError: (e) => reject(new Error(e.text)), onTimeout: () => reject(new Error("timeout")) },
    ));
    assert.equal(ecarts.length, 1);
    // ~10 ko par 80 ms ≈ 1000 kbit/s ; larges bornes pour la gigue des minuteries
    assert.ok(ecarts[0].flux > 300 && ecarts[0].flux < 3000, `flux ${ecarts[0].flux}`);
    p.destroy();
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("chargeur : erreur HTTP remontée à hls.js", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("non", { status: 404, statusText: "Not Found" })) as typeof fetch;
  try {
    const p = preparerV6(H);
    const loader = new p.config.fLoader({});
    const code = await new Promise<number>((resolve) => {
      loader.load({ url: "http://x/seg.ts", responseType: "arraybuffer" }, { timeout: 0 }, {
        onSuccess: () => resolve(-1),
        onError: (e) => resolve(e.code),
        onTimeout: () => resolve(-2),
      });
    });
    assert.equal(code, 404);
    p.destroy();
  } finally {
    globalThis.fetch = realFetch;
  }
});
