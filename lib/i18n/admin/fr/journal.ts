import type { AdminDictionary } from '../index';

// CLDR: French puts 0 in the singular, unlike English.
const isOne = (n: number) => n <= 1;

/**
 * The journal studio: the entry list, the create dialog, the block editor
 * (also used for content pages), its settings and the live preview.
 */
export const journal: AdminDictionary['journal'] = {
  studio: {
    /** The page header's kicker. */
    kicker: 'Contenu',
    title: 'Journal',
    description:
      'Articles du journal, carnets de terrain et longs récits, écrits avec un aperçu en direct.',
    newEntry: 'Nouvel article du journal',
    travelAssistantLink: 'Assistant voyage',
    openInTravelAssistant: 'Ouvrir dans l’assistant voyage',
    emptyTitle: 'Aucun article pour le moment',
    emptyText:
      'Créez votre premier article pour partager un carnet de voyage ou un reportage de mariage.',
    createFirst: 'Créer le premier article',
    /** Reading time on an entry card. */
    readingTime: (minutes: number) => `${minutes} min`,
    draft: 'Brouillon',
    published: 'Publié',
    unlisted: 'Non répertorié',
    /** Shown on a card when the entry has a password. */
    password: 'Mot de passe',
    editInStudio: 'Modifier dans le studio',
    viewLive: 'Voir la page en ligne',
    liveDraftDisabled: 'Publiez d’abord cet article pour ouvrir sa page en ligne',
    searchPlaceholder: 'Rechercher par titre, slug ou texte…',
    searchLabel: 'Rechercher dans le journal',
    filterStatusLabel: 'Filtrer les articles par statut',
    filterAll: (n: number) => `Tous (${n})`,
    filterPublished: (n: number) => `Publiés (${n})`,
    filterDraft: (n: number) => `Brouillons (${n})`,
    noMatches: 'Aucun article ne correspond au filtre actuel.',
    clearFilters: 'Effacer les filtres',
    /** The delete button's tooltip and the confirm dialog's button. */
    deleteEntry: 'Supprimer l’article',
    deleteTitle: (name: string) => `Supprimer « ${name} » ?`,
    deleteMessage: 'Une copie est conservée et peut être restaurée sous Sauvegardes.',
    deleteFailed: 'Échec de la suppression de l’article',
    deleteError: 'Impossible de supprimer l’article. Vérifiez la connexion et réessayez.',
    createFailed: 'Échec de la création de l’article',
    createError: 'Impossible de créer l’article. Vérifiez la connexion et réessayez.',
    albumsError: 'Impossible de charger les albums. Vérifiez la connexion à Immich et réessayez.',

    create: {
      title: 'Créer un nouvel article',
      titleLabel: 'Titre',
      titlePlaceholder: 'par ex. Expédition au cap Nord',
      slugLabel: 'Slug de l’URL',
      slugPlaceholder: 'par ex. expedition-cap-nord',
      /** `slug` is the entry's slug, or `slugFallback` while it is empty. */
      slugHint: (slug: string) => `Sera accessible sur /journal/${slug}`,
      slugFallback: 'slug',
      startFrom: 'Partir de',
      startFromLabel: 'Point de départ de l’article',
      tabTemplates: 'Modèles',
      tabAlbums: 'Albums',
      blank: 'Vide',
      blankDescription: 'Commencer avec un éditeur vide.',
      loadingAlbums: 'Chargement des albums…',
      changeAlbum: 'Changer d’album',
      selectAlbum: 'Choisir un album',
      choosePhotos: 'Choisir des photos',
      choosePhotosSelected: (n: number) =>
        `Choisir des photos (${n} ${isOne(n) ? 'sélectionnée' : 'sélectionnées'})`,
      selectedPhotos: 'Photos sélectionnées',
      albumNote: 'Seules les photos sélectionnées dans cet album seront ajoutées à l’article.',
      pickerTitle: 'Choisir des photos dans cet album',
      creating: 'Création…',
      submit: 'Créer & ouvrir le studio',
    },
  },

  /**
   * The names and descriptions of the starting templates, by template id
   * (`lib/journalTemplates.ts`). The blocks a template inserts stay as written.
   */
  templates: {
    wedding: {
      name: 'Mariage',
      description:
        'La date et le lieu d’emblée, une photo d’ouverture, une phrase des vœux, les invités en grille.',
    },
    hiking: {
      name: 'Randonnée / plein air',
      description:
        'Distance et dénivelé en repères, le sentier en grille, l’itinéraire sur une carte.',
    },
    travel: {
      name: 'Voyage',
      description: 'Le voyage sur une carte, puis une étape par section avec deux photos chacune.',
    },
    birthday: {
      name: 'Anniversaire / famille',
      description: 'Presque pas de texte — tout l’album en grille et une image pleine largeur.',
    },
    'portrait-session': {
      name: 'Séance portrait',
      description:
        'Des images larges seules, qui respirent, et une citation de la personne photographiée.',
    },
    'behind-the-scenes': {
      name: 'Coulisses',
      description:
        'La préparation et la prise de vue en paire, puis le résultat final pour conclure.',
    },
    pets: {
      name: 'Animaux',
      description: 'Des paires prises sur le vif, un portrait rapproché plein de caractère.',
    },
    'new-series': {
      name: 'Nouvelle série',
      description:
        'S’ouvre sur une déclaration, puis des paires photo-texte qui présentent le projet.',
    },
  },

  /** The editor of one entry, also used for content pages. */
  editor: {
    loadFailedFallback: 'L’article n’a pas pu être chargé.',
    conflictKept:
      'Non enregistré — le contenu a été modifié ailleurs. Vos modifications sont toujours là.',
    saveFailed: 'Échec de l’enregistrement',
    saveErrorEntry: 'Impossible d’enregistrer l’article. Vérifiez la connexion et réessayez.',
    saveErrorPage: 'Impossible d’enregistrer la page. Vérifiez la connexion et réessayez.',
    openingEntry: 'Ouverture du studio du journal…',
    openingPage: 'Ouverture de l’éditeur de page…',
    loadFailedEntry: 'Cet article n’a pas pu être chargé.',
    loadFailedPage: 'Cette page n’a pas pu être chargée.',
    albumListFailed: (error: string) => `Liste des albums : ${error}`,
    loadFailedNote:
      'Rien n’a été modifié. L’enregistrement reste désactivé tant que le contenu n’est pas chargé, pour qu’un éditeur vide ne puisse pas l’écraser.',
    backToEntries: 'Retour aux articles',
    backToPages: 'Retour aux pages',
    /** The top bar's back button. */
    allEntries: '← Tous les articles',
    pages: '← Pages',
    storyTitlePlaceholder: 'Titre de l’article…',
    storyTitleLabel: 'Titre de l’article',
    pageTitlePlaceholder: 'Titre de la page…',
    pageTitleLabel: 'Titre de la page',
    modeLabel: 'Mode de l’éditeur',
    modeBlocks: 'Blocs visuels',
    modeMarkdown: 'Markdown brut',
    storySettings: 'Réglages de l’article',
    pageSettings: 'Réglages de la page',
    publish: 'Publier',
    unpublish: 'Dépublier',
    publishTitle: 'Publier la page et l’enregistrer maintenant',
    unpublishTitle: 'Repasser la page en brouillon et l’enregistrer maintenant',
    publishEntryTitle: 'Publier l’article et l’enregistrer maintenant',
    unpublishEntryTitle: 'Repasser l’article en brouillon et l’enregistrer maintenant',
    /** Link to the published page. */
    live: 'En ligne',
    liveDraftDisabled: 'Brouillon — publiez d’abord pour ouvrir la page en ligne',
    saving: 'Enregistrement…',
    saveChanges: 'Enregistrer les modifications',
    saved: 'Enregistré',
    markdownPlaceholder: 'Écrivez en Markdown ici…',
    addBlock: 'Ajouter un bloc :',
    addText: '+ Texte',
    addHeading: '+ Titre',
    addQuote: '+ Citation',
    addFacts: '+ Repères',
    addPhoto: '+ Photo',
    addPhotos: '+ Photos',
    addPair: '+ Paire de photos',
    addGrid: '+ Grille de photos',
    addAlbum: '+ Album',
    addMap: '+ Carte',
    moveUp: 'Monter le bloc',
    moveDown: 'Descendre le bloc',
    deleteBlock: 'Supprimer le bloc',
    resize: 'Redimensionner l’éditeur et l’aperçu',
    undo: 'Annuler',
    redo: 'Rétablir',
    blockDeleted: 'Bloc supprimé',
    insertBlockHere: 'Insérer un bloc ici',
    addPhotoUnified: '+ Image(s)',
    sidePanelLabel: 'Vue de l’éditeur',
    panelFocus: 'Édition',
    panelFilmstrip: 'Pellicule',
    panelPreview: 'Aperçu',
    filmstripAlbumSelect: 'Album source',
    filmstripChooseAlbum: 'Choisir un album Immich…',
    filmstripLoading: 'Chargement des photos…',
    filmstripEmpty: 'Aucune photo dans cette vue.',
    filmstripLoadMore: 'Charger plus',
    filmstripHint:
      'Glissez une photo dans le récit ou sur une autre photo pour les associer. Cliquez pour ajouter.',
    filmstripUsedBadge: 'Utilisée',
    dropPhotoHere: 'Déposer la photo ici',
    snapToCombine: 'Associer en paire / grille',
    shuffleRhythm: 'Rythme',
    rhythmEditorial: 'Éditorial',
    rhythmMagazine: 'Mix Magazine',
    rhythmCinema: 'Cinéma (Plein)',
    slashPhoto: 'Photo(s) (1, Paire ou Grille)',
    slashHeading: 'Titre',
    slashQuote: 'Citation',
    slashFacts: 'Repères',
    slashAlbum: 'Album Immich',
    slashMap: 'Carte',
    slashEmpty: 'Aucun bloc correspondant',
  },

  /** Titles of the photo picker, by what it is opened for. */
  pickerTitles: {
    unifiedPhotos: 'Ajouter des photos (1 = Photo, 2 = Paire, 3+ = Grille)',
    storyPhoto: 'Choisir une photo pour l’article',
    photos: 'Ajouter des photos (un bloc chacune)',
    pair: 'Choisir les photos de la paire',
    pairPhoto: (n: number) => `Choisir la photo n° ${n} de la paire`,
    grid: 'Choisir les photos de la grille',
    gridPhoto: (n: number) => `Choisir la photo n° ${n} de la grille`,
    mapPhoto: 'Choisir une photo à placer sur la carte',
    cover: 'Choisir la photo de couverture',
  },

  /**
   * The text a new block starts with. It is written into the entry, so it is
   * in the panel's language at the time the block is added.
   */
  blockDefaults: {
    heading: 'Nouveau titre',
    paragraph: 'Saisissez un paragraphe ici…',
    quote: 'Saisissez la citation…',
  },

  /** The fields of each block type. */
  blocks: {
    headingLevel: 'Niveau de titre',
    headingPlaceholder: 'Titre…',
    text: 'Texte',
    /** Keep the Markdown markers (`**`, `*`, `[…](…)`) as they are. */
    textPlaceholder: 'Texte (**gras**, *italique*, [lien](https://…))',
    quotePlaceholder: 'Texte de la citation…',
    authorPlaceholder: 'Auteur ou source (facultatif)',
    legacyRef: (ref: string) =>
      `La référence « ${ref} » est une ancienne position dans l’album, pas une photo. Elle n’apparaîtra pas sur la page publiée — choisissez une photo ci-dessous.`,
    legacyRefs: (refs: string[]) =>
      `Les références « ${refs.join(' », « ')} » sont d’anciennes positions dans l’album, pas des photos. Elles n’apparaîtront pas sur la page publiée — choisissez des photos ci-dessous.`,
    changePhoto: 'Changer la photo',
    pickPhoto: 'Choisir une photo',
    /** An empty photo tile. */
    pick: '+ Choisir',
    photoLayout: 'Mise en page de la photo',
    layoutContained: 'Contenue (largeur de colonne)',
    layoutWide: 'Large (largeur étendue)',
    layoutFullbleed: 'Pleine largeur (bord à bord)',
    changePhotoButton: 'Changer la photo',
    pillContained: 'Contenu',
    pillWide: 'Large',
    pillFullbleed: 'Plein',
    setCover: 'Couverture',
    pairWithNext: 'Associer',
    splitPair: 'Séparer en 2',
    replacePhoto: 'Remplacer',
    useImmichCaption: 'Texte Immich',
    captionPlaceholder: 'Légende (facultatif)',
    changePairPhoto: (n: number) => `Changer la photo ${n} de la paire`,
    pickPairPhoto: (n: number) => `Choisir la photo ${n} de la paire`,
    pickPairSlot: (n: number) => `+ Choisir la photo n° ${n}`,
    pickBoth: 'Choisir les deux photos',
    swapPair: 'Inverser',
    pairCaptionPlaceholder: 'Légende commune de la paire (facultatif)',
    /** Alt text of a picked photo's thumbnail. */
    thumb: 'Vignette',
    pickGridSlot: (n: number) => `+ Choisir n° ${n}`,
    removePhoto: (n: number) => `Retirer la photo n° ${n}`,
    movePhotoLeft: (n: number) => `Avancer la photo n° ${n}`,
    movePhotoRight: (n: number) => `Reculer la photo n° ${n}`,
    addPhoto: 'Ajouter une photo',
    pickSeveral: 'En choisir plusieurs',
    gridHint: 'Trois photos ou plus, disposées en rangées de trois.',
    gridCaptionPlaceholder: 'Légende commune de la grille (facultatif)',
    factLabelPlaceholder: 'Libellé, par ex. Distance',
    factValuePlaceholder: 'Valeur, par ex. 21 km',
    removeFact: (n: number) => `Retirer le repère n° ${n}`,
    addFact: 'Ajouter un repère',
    fillFactsFromPhotos: 'Remplir depuis les photos',
    changeAlbum: 'Changer d’album',
    pickAlbum: 'Choisir un album',
    albumPhotoCount: (n: number) => `${n} ${isOne(n) ? 'photo' : 'photos'} dans l’album`,
    albumLoading: 'chargement…',
    count: 'Nombre',
    /** Placeholder of the empty Count field: every photo. */
    countAll: 'toutes',
    skip: 'Ignorer',
    layout: 'Mise en page',
    albumLayoutGrid: 'Grille (rangées de trois)',
    albumLayoutPairs: 'Paires (rangées de deux)',
    albumLayoutWide: 'Large (une par rangée)',
    albumLayoutSmart: 'Rythme éditorial intelligent (paires & grands formats auto)',
    albumCaptionPlaceholder: 'Légende de l’ensemble (facultatif)',
    albumHint:
      'Les photos suivent l’ordre de l’album (un ordre manuel dans la galerie passe en premier). Nombre et Ignorer en choisissent une tranche ; laissez le nombre vide pour toutes.',
    mapOff:
      'La carte est désactivée dans Paramètres → Général. Ce bloc ne s’affichera pas tant qu’elle n’est pas activée.',
    mapCaptionPlaceholder: 'Légende, par ex. Busan → Séoul (facultatif)',
    pointLabelPlaceholder: 'Libellé (facultatif)',
    /** Short placeholders of the coordinate fields. */
    lat: 'Lat.',
    latitude: 'Latitude',
    lng: 'Long.',
    longitude: 'Longitude',
    pickPhotoTile: '+ Choisir une photo',
    allPhotosItem: 'Toutes les photos géolocalisées de cet article, dans l’ordre',
    movePinUp: 'Monter le marqueur',
    movePinDown: 'Descendre le marqueur',
    removePin: 'Retirer le marqueur',
    invalidCoordinates:
      'Un point exige une latitude comprise entre ±90 et une longitude comprise entre ±180. Les points sans coordonnées valides ne sont pas enregistrés.',
    addPoint: 'Point',
    addPhotoPin: 'Marqueur photo',
    addAllPhotos: 'Toutes les photos géolocalisées',
    connectLine: 'Relier les marqueurs par une ligne',
    mapClickHint: 'Cliquez sur la carte pour ajouter une étape.',
    mapHint:
      'Les points saisis s’affichent aussitôt dans l’aperçu. Les marqueurs photo sont placés sur la page en ligne d’après le GPS de la photo, selon la précision de localisation de l’album.',
  },

  storySettings: {
    title: 'Réglages & métadonnées de l’article',
    subtitle: 'Sous-titre',
    subtitlePlaceholder: 'par ex. Carnet de notre voyage d’hiver',
    author: 'Auteur',
    authorPlaceholder: 'par ex. Ralf',
    date: 'Date de publication',
    cover: 'Photo de couverture',
    coverAlt: 'Couverture',
    chooseCover: 'Choisir la couverture',
    coverAutomatic: 'Première photo (automatique)',
    coverFromStory: (n: number) => `Photos de cet article (${n})`,
    chooseFromLibrary: 'Parcourir la bibliothèque…',
    password: 'Protection par mot de passe (facultatif)',
    draft: 'Garder en brouillon (masqué de la liste publique /journal)',
    hidden:
      'Non répertorié — accessible uniquement par lien direct (masqué de /journal et du sitemap)',
    done: 'Terminé',
  },

  pageSettings: {
    title: 'Réglages de la page',
    description: 'Description SEO',
    descriptionPlaceholder:
      'Une ou deux phrases pour les moteurs de recherche et les aperçus de liens',
    draft: 'Brouillon',
    draftDescription: 'Vous seul voyez un brouillon, et il reste hors du menu et du sitemap.',
    password: 'Mot de passe (facultatif)',
    passwordLabel: 'Mot de passe de la page',
    note: 'Les réglages sont enregistrés avec la page. L’URL et la place dans le menu se définissent dans Pages.',
  },

  preview: {
    label: 'Aperçu du thème en temps réel',
    widthLabel: 'Largeur de l’aperçu',
    desktop: 'Ordinateur',
    mobile: 'Mobile',
  },

  autoComposeLabels: {
    dayPrefix: 'Jour',
    morning: 'Matin',
    afternoon: 'Après-midi',
    evening: 'Soir',
    date: 'Période',
    places: 'Lieux',
    gear: 'Matériel',
    distance: 'Parcours',
    photos: 'Vues',
  },

  lighttable: {
    title: (albumName?: string) =>
      albumName ? `Table lumineuse : ${albumName}` : 'Table lumineuse',
    albumStats: (total: number, favs: number) =>
      favs > 0 ? `${total} images · ${favs} favoris` : `${total} images`,
    filterAll: (n: number) => `Toutes (${n})`,
    filterFavorites: (n: number) => `Favoris (${n})`,
    filterByDay: 'Filtrer par jour',
    allDays: (n: number) => `Tous les ${n} jours`,
    dayOption: (n: number, date: string) => `Jour ${n} (${date})`,
    searchPlaceholder: 'Filtrer par nom, lieu ou description…',
    selectVisible: (n: number) => `Tout sélectionner (${n})`,
    clear: 'Effacer',
    gridLabel: 'Photos de l’album',
    noMatch: 'Aucune photo ne correspond.',
    toggleRhythm: 'Rythme auto',
    toggleChapters: 'Chapitres jour/lieu',
    toggleFacts: 'Repères',
    toggleMap: 'Carte',
    toggleDescriptions: (n: number) => `Légendes Immich (${n})`,
    summaryText: (s: {
      photoCount: number;
      chapterCount: number;
      placeCount: number;
      hasMap: boolean;
    }) => {
      const parts = [`${s.photoCount} ${s.photoCount === 1 ? 'image' : 'images'}`];
      if (s.chapterCount > 0) parts.push(`${s.chapterCount} chapitres`);
      if (s.placeCount > 0) parts.push(`${s.placeCount} lieux`);
      if (s.hasMap) parts.push('Carte');
      return parts.join(' · ');
    },
    pickPrompt: 'Choisissez les photos à inclure dans l’histoire.',
    confirm: (n: number) => (n === 1 ? 'Ajouter 1 photo' : `Utiliser ${n} photos`),
  },

  travelAssistant: {
    title: 'Assistant récit de voyage',
    backToJournal: 'Journal',
    scrollToTop: 'Haut de page',
    stepperAria: 'Étapes de l’assistant voyage',
    steps: {
      1: '1. Itinéraire & étapes',
      2: '2. Choisir les photos',
      3: '3. Style & aperçu',
    },
    counter: (picked: number, stops: number) => `${picked} photos · ${stops} étapes`,
    reset: 'Réinitialiser',
    changeAlbum: 'Changer d’album',
    partPrefix: 'Partie',
    stops: {
      albumSelectHint: 'Choisissez un album de vacances Immich à transformer en récit structuré.',
      albumSearchPlaceholder: 'Rechercher des albums…',
      albumCount: (n: number) => (n === 1 ? '1 élément' : `${n} éléments`),
      groupingLabel: 'Regroupement',
      grouping: {
        'by-place': 'Par lieu',
        smart: 'Jour + lieu',
        'by-day': 'Par jour',
      },
      includeVideos: 'Inclure les vidéos',
      presetsLabel: 'Sélection',
      presets: {
        compact: 'Compact ~20',
        balanced: 'Équilibré ~40',
        rich: 'Complet ~65',
        favorites: 'Favoris',
      },
      stopTitleAria: (n: number) => `Titre de l’étape ${n}`,
      included: 'Incluse',
      skipped: 'Ignorée',
      stopAssets: (total: number, moments: number) => `${total} éléments · ${moments} moments`,
      stopPicked: (picked: number, total: number) => `${picked} sur ${total} choisis`,
      moveUp: 'Monter l’étape',
      moveDown: 'Descendre l’étape',
      splitByDay: 'Couper par jour',
      splitByAreas: 'Couper par quartier',
      mergeNext: 'Fusionner avec la suivante',
      curateStop: 'Choisir les photos',
      stats: {
        days: 'Jours',
        places: 'Lieux',
        distance: 'Distance',
        favorites: 'Favoris',
        media: 'Photos / vidéos',
        cameras: 'Appareils',
      },
    },
    curate: {
      stopRailAria: 'Étapes du voyage',
      stopTitle: 'Titre du chapitre',
      autoPickStop: 'Sélection auto',
      pickFavorites: 'Ajouter les favoris',
      clearStop: 'Vider l’étape',
      noteLabel: 'Note d’introduction',
      notePlaceholder: 'Courte note sur cette étape (optionnel)…',
      filterLabel: 'Filtrer les éléments',
      filterMoments: (n: number) => `Moments (${n})`,
      filterPicked: (n: number) => `Choisis (${n})`,
      filterFavorites: (n: number) => `Favoris (${n})`,
      filterVideos: (n: number) => `Vidéos (${n})`,
      filterAll: (n: number) => `Tout (${n})`,
      searchPlaceholder: 'Filtrer fichier, lieu, légende…',
      emptyFilter: 'Aucun élément ne correspond au filtre.',
      noIncludedStops: 'Activez au moins une étape à l’étape 1.',
      burstHeader: (n: number) => `Série de moments (${n} prises)`,
      splitHere: 'Diviser le chapitre ici',
      bestFrame: 'Meilleure',
      heroBadge: 'Hero',
      video: 'Vidéo',
      expandBurst: (n: number) => `Comparer les ${n} prises`,
      openLoupe: 'Ouvrir l’aperçu rapide',
      loadMore: (remaining: number) => `Afficher plus (${remaining} restants)`,
    },
    loupe: {
      dialogLabel: 'Aperçu rapide photo',
      video: 'Vidéo',
      hints: '←/→ naviguer · P/Espace choisir · H hero · C couverture · B série · Échap fermer',
      prev: 'Élément précédent',
      next: 'Élément suivant',
      pick: 'Choisir',
      picked: 'Choisi',
      setHero: 'Hero chapitre',
      heroActive: 'Hero actif',
      setCover: 'Définir couverture',
      coverActive: 'Couverture',
      burstToggle: (n: number) => `Série (${n})`,
      burstStrip: 'Prises de ce moment',
    },
    preview: {
      titleLabel: 'Titre',
      titlePlaceholder: 'ex. Deux semaines au Japon',
      slugLabel: 'Slug URL',
      subtitleLabel: 'Sous-titre',
      subtitlePlaceholder: 'ex. Des néons de Tokyo aux côtes paisibles',
      introLabel: 'Introduction (optionnel)',
      introPlaceholder: 'Posez l’ambiance du voyage…',
      coverLabel: 'Photo de couverture',
      rhythmLabel: 'Rythme photo',
      rhythm: {
        editorial: 'Éditorial',
        magazine: 'Magazine',
        cinema: 'Cinéma',
      },
      mapLabel: 'Carte de l’itinéraire',
      map: {
        top: 'En haut',
        bottom: 'En bas',
        off: 'Masquée',
      },
      includeFacts: 'Ajouter le bloc infos',
      useCaptions: 'Utiliser les légendes Immich',
      keepDraft: 'Enregistrer en brouillon',
      keepUnlisted: 'Non répertorié (masqué de /journal, lien direct uniquement)',
      creating: 'Création du brouillon…',
      createCta: 'Créer le brouillon et ouvrir l’éditeur',
    },
  },
};
