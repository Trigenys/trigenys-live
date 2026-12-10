// Cloudflare Pages ignore les requêtes Range (200 au lieu de 206) : sans elles, Chrome ne sait pas
// se déplacer dans une vidéo et Safari refuse de la lire. Une URL blob: est toujours navigable.
// shortcut: charge le fichier entier en mémoire (≤ 1 Mo ici) ; passer par un hébergement qui sert le 206 si les vidéos grossissent.
export function loadVideo(v: HTMLVideoElement, url: string): Promise<void> {
  return fetch(url)
    .then((r) => (r.ok ? r.blob() : Promise.reject(r.status)))
    .then((b) => { v.src = URL.createObjectURL(b); })
    .catch(() => { v.src = url; });
}
