// Identité de l'éditeur et textes institutionnels (FR/EN) de Prisme.
// Source de l'identité : Trigenys/trigenys-website, site/src/site.json (organization, legal).
// Un champ légal à null n'est pas affiché et le build le signale : à compléter avec les documents officiels, jamais par estimation.

export type Lang = "fr" | "en";

export const PUBLISHER = {
  name: "Trigenys Group",
  url: "https://www.trigenys.com/",
  orgId: "https://www.trigenys.com/#org",
  email: "business@trigenys.com",
  phone: "+237 670 75 43 72",
  phoneHref: "tel:+237670754372",
  whatsapp: "https://wa.me/237670754372",
};

export const LEGAL_FIELDS: { fr: string; en: string; value: string | null }[] = [
  { fr: "Raison sociale", en: "Registered name", value: null },
  { fr: "Forme juridique", en: "Legal form", value: null },
  { fr: "Immatriculation (RCCM)", en: "Trade register (RCCM)", value: null },
  { fr: "Numéro d'identifiant unique (NIU)", en: "Taxpayer number (NIU)", value: null },
  { fr: "Directeur de la publication", en: "Publication director", value: null },
];

export const UPDATED = { fr: "10 décembre 2026", en: "10 December 2026" };

export const ROUTES = {
  home: { fr: "/", en: "/" },
  partners: { fr: "/partenaires/", en: "/en/partners/" },
  legal: { fr: "/informations-legales/", en: "/en/legal/" },
} as const;

const mail = (subject: string) => `mailto:${PUBLISHER.email}?subject=${encodeURIComponent(subject)}`;

export const UI = {
  fr: {
    switchLabel: "English",
    switchHreflang: "en",
    back: "Retour au site",
    publisherLine: "Prisme est un produit de",
    publisherWhere: "Douala et Yaoundé, Cameroun.",
    footerLinks: { partners: "Partenaires", about: "À propos", contact: "Contact", legal: "Mentions légales", privacy: "Confidentialité", terms: "Conditions d'utilisation", rights: "Droits audiovisuels" },
    source: "Code source sur GitHub",
    updated: "Dernière mise à jour :",
  },
  en: {
    switchLabel: "Français",
    switchHreflang: "fr",
    back: "Back to the site",
    publisherLine: "Prisme is a product of",
    publisherWhere: "Douala and Yaoundé, Cameroon.",
    footerLinks: { partners: "Partners", about: "About", contact: "Contact", legal: "Legal notice", privacy: "Privacy", terms: "Terms of use", rights: "Content rights" },
    source: "Source code on GitHub",
    updated: "Last updated:",
  },
};

export const PARTNERS = {
  fr: {
    title: "Partenaires — Prisme, plateforme OTT de télévision en direct",
    description: "Prisme, édité par Trigenys au Cameroun, cherche des contenus sous licence et des partenaires de distribution : diffuseurs, ayants droit, agrégateurs, chaînes FAST.",
    nav: [["#a-propos", "À propos"], ["#partenariats", "Partenariats"], ["#contact", "Contact"]],
    kicker: "Diffuseurs, ayants droit, agrégateurs",
    h1: ["Une plateforme OTT de télévision en direct, ", "éditée par Trigenys."],
    lead: "Prisme démarre au Cameroun et vise l'Afrique subsaharienne. Nous cherchons des contenus sous licence et des partenaires pour les distribuer.",
    cta: "Proposer un partenariat",
    mailSubject: "Partenariat Prisme",
    facts: [
      ["Éditeur", "Trigenys Group, Douala et Yaoundé"],
      ["Marché initial", "Cameroun"],
      ["Expansion visée", "Afrique subsaharienne"],
      ["Stade", "Bêta, avant commercialisation"],
      ["Langues", "Français et anglais"],
    ],
    about: {
      h: "À propos de Prisme",
      p: [
        "Prisme est une application Android de télévision en direct et de divertissement. Elle est conçue pour les réseaux mobiles instables : la qualité d'image s'adapte au débit disponible et un mode économie de données plafonne la consommation.",
        "Trigenys Group, éditeur de logiciels basé à Douala et Yaoundé, conçoit, développe et exploite Prisme.",
      ],
      stateH: "Où en est Prisme aujourd'hui",
      state: [
        "Une version de test est distribuée gratuitement sous forme d'APK, hors magasin d'applications.",
        "Le catalogue actuel est un catalogue de démonstration : des chaînes fictives et des flux de test publics, libres de droits.",
        "Aucune chaîne tierce n'est distribuée et aucun accord de distribution n'est signé à ce jour.",
      ],
    },
    partners: {
      h: "Ce que nous cherchons",
      lead: "Nous voulons construire le catalogue de Prisme uniquement avec des contenus licenciés, en accord avec leurs ayants droit.",
      whoH: "Avec qui",
      who: ["Chaînes et diffuseurs de télévision", "Propriétaires et distributeurs de contenus", "Agrégateurs audiovisuels", "Distributeurs de chaînes FAST", "Partenaires technologiques et commerciaux"],
      whatH: "Quels contenus",
      what: ["Sport", "Cinéma", "Séries", "Information", "Jeunesse", "Musique", "Documentaires", "Divertissement"],
      modelsH: "Quels modèles",
      models: "Nous sommes ouverts aux modèles FAST, AVOD et SVOD ainsi qu'aux accords de partage de revenus. Aucun de ces modèles n'est encore en service : ils seront définis avec nos premiers partenaires.",
    },
    rights: {
      h: "Le respect des droits d'abord",
      p: "Un contenu n'entre au catalogue qu'avec l'accord écrit de son ayant droit, et dans le respect des territoires, des fenêtres et des conditions techniques prévus par la licence.",
      link: "Lire notre politique sur les droits audiovisuels",
    },
    contact: {
      h: "Nous écrire",
      p: "Pour une proposition, indiquez votre société, les chaînes ou programmes concernés, les territoires et le modèle envisagé. Nous répondons en français et en anglais.",
      email: "E-mail",
      phone: "Téléphone et WhatsApp",
      where: "Implantations",
      whereV: "Douala et Yaoundé, Cameroun",
    },
  },
  en: {
    title: "Partners — Prisme, a live TV OTT platform",
    description: "Prisme, published by Trigenys in Cameroon, is looking for licensed content and distribution partners: broadcasters, rights holders, aggregators, FAST channels.",
    nav: [["#about", "About"], ["#partnerships", "Partnerships"], ["#contact", "Contact"]],
    kicker: "Broadcasters, rights holders, aggregators",
    h1: ["A live TV OTT platform, ", "published by Trigenys."],
    lead: "Prisme is launching in Cameroon, with sub-Saharan Africa as its next horizon. We are looking for licensed content and partners to distribute it.",
    cta: "Propose a partnership",
    mailSubject: "Prisme partnership",
    facts: [
      ["Publisher", "Trigenys Group, Douala and Yaoundé"],
      ["Launch market", "Cameroon"],
      ["Expansion target", "Sub-Saharan Africa"],
      ["Stage", "Beta, pre-commercial"],
      ["Languages", "French and English"],
    ],
    about: {
      h: "About Prisme",
      p: [
        "Prisme is an Android app for live TV and entertainment. It is built for unstable mobile networks: picture quality adapts to the available bandwidth, and a data saver mode caps consumption.",
        "Trigenys Group, a software publisher based in Douala and Yaoundé, designs, develops and operates Prisme.",
      ],
      stateH: "Where Prisme stands today",
      state: [
        "A test version is distributed free of charge as an APK, outside app stores.",
        "The current catalogue is a demo catalogue: fictitious channels and public, royalty-free test streams.",
        "No third-party channel is distributed, and no distribution agreement has been signed to date.",
      ],
    },
    partners: {
      h: "What we are looking for",
      lead: "We intend to build the Prisme catalogue exclusively with licensed content, in agreement with its rights holders.",
      whoH: "Who with",
      who: ["TV channels and broadcasters", "Content owners and distributors", "Content aggregators", "FAST channel distributors", "Technology and commercial partners"],
      whatH: "Which content",
      what: ["Sports", "Movies", "Series", "News", "Kids", "Music", "Documentaries", "Entertainment"],
      modelsH: "Which models",
      models: "We are open to FAST, AVOD and SVOD models, as well as revenue-share agreements. None of these models is live yet: they will be shaped with our first partners.",
    },
    rights: {
      h: "Rights come first",
      p: "Content only enters the catalogue with the written consent of its rights holder, and within the territories, windows and technical requirements set by the licence.",
      link: "Read our content rights policy",
    },
    contact: {
      h: "Get in touch",
      p: "For a proposal, please share your company, the channels or programmes concerned, the territories and the model you have in mind. We reply in French and English.",
      email: "Email",
      phone: "Phone and WhatsApp",
      where: "Offices",
      whereV: "Douala and Yaoundé, Cameroon",
    },
  },
};

export const mailto = (lang: Lang) => mail(PARTNERS[lang].mailSubject);

// Pages légales : chaque section est une suite de paragraphes ; [label, valeur] pour les listes de définitions.
type Block = { p: string } | { dl: [string, string][] } | { ul: string[] };
export interface LegalSection { id: string; h: string; blocks: Block[] }

export const LEGAL: Record<Lang, { title: string; description: string; h1: string; lead: string; sections: LegalSection[] }> = {
  fr: {
    title: "Informations légales — Prisme",
    description: "Mentions légales, confidentialité, conditions d'utilisation et politique relative aux droits audiovisuels de Prisme, édité par Trigenys Group.",
    h1: "Informations légales",
    lead: "Qui édite Prisme, quelles données sont traitées, les règles d'utilisation de la version bêta et notre engagement sur les droits audiovisuels.",
    sections: [
      {
        id: "mentions-legales",
        h: "Mentions légales",
        blocks: [
          { dl: [["Éditeur", "Trigenys Group"], ["Implantations", "Douala et Yaoundé, Cameroun"], ["E-mail", PUBLISHER.email], ["Téléphone et WhatsApp", PUBLISHER.phone], ["Site du groupe", "www.trigenys.com"]] },
          { dl: [["Hébergement du site", "Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, États-Unis"], ["Distribution de l'application", "GitHub, Inc. (téléchargements) et un serveur de Trigenys hébergé par OVHcloud (miroir des mises à jour)"]] },
        ],
      },
      {
        id: "confidentialite",
        h: "Politique de confidentialité",
        blocks: [
          { p: "Le site : il ne dépose aucun cookie, n'utilise aucun outil de mesure d'audience ou de publicité et ne contient aucun formulaire. Comme tout hébergeur, Cloudflare traite des données techniques de connexion (adresse IP, navigateur) pour la sécurité et la disponibilité du site." },
          { p: "L'application : elle ne demande ni compte, ni nom, ni e-mail, et n'intègre aucun outil de publicité ou de mesure d'audience. Vos préférences (genres, favoris, mode économie de données) restent sur votre téléphone." },
          { p: "Pour fonctionner, l'application contacte les serveurs qui diffusent les flux vidéo, ainsi que GitHub et le serveur de Trigenys pour vérifier les mises à jour. Ces serveurs reçoivent votre adresse IP, comme pour toute connexion à Internet." },
          { p: `Les messages que vous nous envoyez par e-mail ou WhatsApp servent uniquement à vous répondre. Pour toute demande sur vos données, écrivez à ${PUBLISHER.email}.` },
        ],
      },
      {
        id: "conditions",
        h: "Conditions d'utilisation",
        blocks: [
          { p: "Prisme est en version bêta. L'application est gratuite et fournie à des fins de test : ses fonctions, son catalogue et sa disponibilité peuvent changer ou être interrompus à tout moment, sans préavis." },
          { p: "Le catalogue actuel est un catalogue de démonstration composé de chaînes fictives et de flux de test publics. L'installation se fait à partir d'un fichier APK, sous votre responsabilité ; chaque version publiée est accompagnée de son empreinte SHA-256 pour en vérifier l'intégrité." },
          { p: "Il est interdit d'utiliser Prisme pour enregistrer, copier ou rediffuser des contenus, ou pour contourner une restriction d'accès ou une protection technique." },
          { p: "Ces conditions peuvent évoluer avec le produit. La version en vigueur est celle publiée sur cette page, à la date indiquée ci-dessous." },
        ],
      },
      {
        id: "droits",
        h: "Droits audiovisuels et propriété intellectuelle",
        blocks: [
          { p: "Notre engagement : Prisme ne distribue que des contenus pour lesquels nous détenons une autorisation écrite de l'ayant droit." },
          { ul: [
            "Nous respectons les territoires, les fenêtres de diffusion et les conditions fixés par chaque licence.",
            "Les mesures techniques exigées par une licence, comme la restriction géographique, seront en place avant la mise en ligne du contenu concerné.",
            "Nous n'affichons aucun nom ni logo de chaîne sans l'accord de son titulaire.",
          ] },
          { p: "Aujourd'hui, aucun contenu sous licence n'est distribué : l'application ne présente que des chaînes fictives et des flux de test publics. Les illustrations de genres du site sont des visuels originaux réalisés pour Prisme." },
          { p: `Signalement : si vous estimez qu'un contenu accessible depuis Prisme porte atteinte à vos droits, écrivez à ${PUBLISHER.email} en précisant le contenu concerné et vos droits. Après vérification, le contenu est retiré ou rendu inaccessible.` },
          { p: "Le nom Prisme, l'application, ce site et leurs visuels appartiennent à Trigenys Group, sauf mention contraire. Le code source est consultable publiquement sur GitHub ; cette publication ne vaut pas licence d'utilisation." },
        ],
      },
    ],
  },
  en: {
    title: "Legal information — Prisme",
    description: "Legal notice, privacy, terms of use and content rights policy of Prisme, published by Trigenys Group.",
    h1: "Legal information",
    lead: "Who publishes Prisme, what data is processed, the rules for using the beta version, and our commitment on content rights.",
    sections: [
      {
        id: "legal-notice",
        h: "Legal notice",
        blocks: [
          { dl: [["Publisher", "Trigenys Group"], ["Offices", "Douala and Yaoundé, Cameroon"], ["Email", PUBLISHER.email], ["Phone and WhatsApp", PUBLISHER.phone], ["Group website", "www.trigenys.com"]] },
          { dl: [["Website hosting", "Cloudflare, Inc., 101 Townsend St, San Francisco, CA 94107, United States"], ["App distribution", "GitHub, Inc. (downloads) and a Trigenys server hosted by OVHcloud (update mirror)"]] },
        ],
      },
      {
        id: "privacy",
        h: "Privacy policy",
        blocks: [
          { p: "The website sets no cookies, uses no analytics or advertising tools, and contains no forms. Like any host, Cloudflare processes technical connection data (IP address, browser) for the security and availability of the site." },
          { p: "The app requires no account, name or email, and includes no advertising or analytics tools. Your preferences (genres, favourites, data saver mode) stay on your phone." },
          { p: "To work, the app connects to the servers that deliver the video streams, and to GitHub and the Trigenys server to check for updates. These servers receive your IP address, as with any Internet connection." },
          { p: `Messages you send us by email or WhatsApp are used only to reply to you. For any request about your data, write to ${PUBLISHER.email}.` },
        ],
      },
      {
        id: "terms",
        h: "Terms of use",
        blocks: [
          { p: "Prisme is in beta. The app is free and provided for testing purposes: its features, catalogue and availability may change or be discontinued at any time, without notice." },
          { p: "The current catalogue is a demo catalogue of fictitious channels and public test streams. The app is installed from an APK file at your own discretion; each published version comes with its SHA-256 checksum so you can verify its integrity." },
          { p: "You may not use Prisme to record, copy or redistribute content, or to circumvent an access restriction or technical protection." },
          { p: "These terms may change as the product evolves. The version in force is the one published on this page, as of the date below." },
        ],
      },
      {
        id: "content-rights",
        h: "Content rights and intellectual property",
        blocks: [
          { p: "Our commitment: Prisme only distributes content for which we hold written authorisation from the rights holder." },
          { ul: [
            "We respect the territories, release windows and conditions set by each licence.",
            "Technical measures required by a licence, such as geo-restriction, will be in place before the content concerned goes live.",
            "We do not display any channel name or logo without its owner's consent.",
          ] },
          { p: "Today, no licensed content is distributed: the app only shows fictitious channels and public test streams. The genre illustrations on this site are original artwork created for Prisme." },
          { p: `Notice: if you believe content accessible through Prisme infringes your rights, write to ${PUBLISHER.email}, identifying the content and your rights. After verification, the content is removed or disabled.` },
          { p: "The Prisme name, the app, this site and their visuals belong to Trigenys Group, unless stated otherwise. The source code is publicly viewable on GitHub; its publication does not grant a licence to use it." },
        ],
      },
    ],
  },
};
