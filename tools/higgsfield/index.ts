// Exemple : génération texte → vidéo avec Seedance 2.5 via le SDK Higgsfield.
// La clé est lue au lancement depuis .env.local (HF_CREDENTIALS=KEY_ID:KEY_SECRET),
// jamais affichée ni journalisée. Lancer : npm start (requête facturée).
import { existsSync } from "node:fs";
import { config, higgsfield } from "@higgsfield/client/v2";

const MODEL = "bytedance/seedance-2.5/text-to-video";
const ENV_FILE = new URL("./.env.local", import.meta.url);

if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const credentials = process.env.HF_CREDENTIALS?.trim();
if (!credentials || !credentials.includes(":")) {
  console.error(
    "HF_CREDENTIALS absent ou mal formé (attendu KEY_ID:KEY_SECRET). Lancer d'abord ./set-key.ps1.",
  );
  process.exit(2);
}
config({ credentials });

try {
  const result = await higgsfield.subscribe(MODEL, {
    input: {
      prompt: "A cinematic scene at sunset",
      duration: 5,
      resolution: "720p",
      aspect_ratio: "16:9",
    },
    withPolling: true,
  });

  const status = String(result.status);
  if (status === "completed" && result.video?.url) {
    console.log(result.video.url);
  } else {
    const reason =
      status === "nsfw" ? "refusée par la modération"
      : status === "failed" ? "échouée"
      : status === "canceled" || status === "cancelled" ? "annulée"
      : status === "completed" ? "terminée sans URL de vidéo"
      : `état inattendu « ${status} »`;
    console.error(`Génération ${reason} (requête ${result.request_id}).`);
    process.exit(1);
  }
} catch (err) {
  // Les erreurs du SDK (authentification, crédits, validation, délai) ne contiennent pas la clé.
  const e = err as Error & { status?: number };
  console.error(`Échec de l'appel : ${e.name}${e.status ? ` ${e.status}` : ""} — ${e.message}`);
  process.exit(1);
}
