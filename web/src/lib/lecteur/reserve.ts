// Une seule lecture préparée à l'avance : la suivante remplace la précédente, et une trop ancienne est jetée
// (les adresses à jeton expirent).

const VALIDITE_MS = 5 * 60e3;

export class Reserve<T extends { destroy(): void }> {
  private place: { url: string; lecture: T; at: number } | null = null;

  poser(url: string, lecture: T, maintenant = Date.now()) {
    this.vider();
    this.place = { url, lecture, at: maintenant };
  }

  contient(url: string, maintenant = Date.now()): boolean {
    return this.place?.url === url && maintenant - this.place.at < VALIDITE_MS;
  }

  garde(lecture: T): boolean {
    return this.place?.lecture === lecture;
  }

  /** Cède la lecture à l'appelant, qui devient responsable de la détruire. */
  prendre(url: string, maintenant = Date.now()): T | null {
    if (!this.contient(url, maintenant)) return null;
    const { lecture } = this.place!;
    this.place = null;
    return lecture;
  }

  vider() {
    this.place?.lecture.destroy();
    this.place = null;
  }
}
