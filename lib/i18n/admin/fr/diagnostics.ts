import type { AdminDictionary } from '../index';

// CLDR: French puts 0 in the singular, unlike English.
const isOne = (n: number) => n <= 1;

/**
 * The diagnostics page (`app/admin/components/DiagnosticsView.tsx`). The doctor's
 * findings themselves are in `doctor.ts`; the alt-text finding is built here,
 * on the page, and lives under `altText`.
 */
export const diagnostics: AdminDictionary['diagnostics'] = {
  groups: {
    connection: 'Connexion',
    security: 'Sécurité',
    content: 'Contenu',
  },

  levels: {
    ok: 'OK',
    warn: 'À vérifier',
    error: 'Problème',
  },

  fixes: {
    howToSetIt: 'Comment le définir',
    cdnSetup: 'Configurer le CDN',
    openSettings: 'Ouvrir les paramètres',
    openPages: 'Ouvrir les pages',
    openInPages: 'Ouvrir dans Pages',
    howToFix: 'Comment corriger',
    howToSetUp: 'Comment le configurer',
    apiKeyPermissions: 'Permissions de la clé API',
  },

  altText: {
    captionsOffTitle: 'Les descriptions des photos ne servent pas de texte alternatif',
    captionsOffDetail:
      '« Description de la photo » est désactivé dans Paramètres → Général, donc chaque photo du site a un texte alternatif vide, quel que soit le contenu d’Immich.',
    /** Appended to the details below, so it starts with a space. */
    unreadable: (n: number) =>
      isOne(n)
        ? ` ${n} album n’a pas pu être lu et n’est pas compté.`
        : ` ${n} albums n’ont pas pu être lus et ne sont pas comptés.`,
    allTitle: (total: number) => `Toutes les photos publiées (${total}) ont un texte alternatif`,
    allDetail: (unreadable: string) => `Chaque photo porte sa description Immich.${unreadable}`,
    missingTitle: (n: number) =>
      isOne(n)
        ? `${n} photo publiée n’a pas de texte alternatif`
        : `${n} photos publiées n’ont pas de texte alternatif`,
    missingDetail: (unreadable: string) =>
      `Folio utilise la description Immich comme texte alternatif. Sans elle, les lecteurs d’écran n’annoncent rien et les moteurs de recherche n’indexent rien pour la photo.${unreadable}`,
    pendingTitle: 'Vérification des textes alternatifs…',
    pendingDetail: 'Lecture de chaque album publié ; les grandes photothèques prennent un moment.',
    failedTitle: 'Les textes alternatifs n’ont pas pu être vérifiés',
    failedDetail:
      'Les albums ne se sont pas chargés. Si Immich est déconnecté, c’est la raison — réessayez quand il sera de retour.',
    coverage: (described: number, total: number, percent: number) =>
      `${described} sur ${total} ${isOne(described) ? 'décrite' : 'décrites'} · ${percent} %`,
    albumMissing: (missing: number, total: number) =>
      `${missing} sur ${total} ${isOne(missing) ? 'manquante' : 'manquantes'}`,
    openInImmich: (fileName: string) => `${fileName} — ouvrir dans Immich`,
    more: (n: number) => `+${n} ${isOne(n) ? 'autre' : 'autres'}`,
    showPhotos: 'Afficher les photos',
    hidePhotos: 'Masquer les photos',
    noteAdd:
      'Ajoutez la description dans Immich, puis cliquez sur Recharger dans la barre supérieure.',
    noteExternal: 'Les photos s’ouvrent sur {url}, le domaine externe d’Immich.',
    /** The menu path is Immich's own English UI. */
    noteInternal:
      'Les photos s’ouvrent sur {url} — l’adresse à laquelle Folio joint Immich, que votre navigateur ne pourra peut-être pas ouvrir. Définissez {setting} dans Immich (Administration → Settings → Server) et les liens utiliseront cette adresse.',
    /** The name of the setting in Immich's own (English) interface — kept in English. */
    externalDomain: 'External domain',
  },

  header: {
    kicker: 'Système',
    checking: 'Vérification…',
    allClear: 'Rien ne requiert votre attention',
    attention: (n: number, total: number) =>
      isOne(n)
        ? `${n} contrôle sur ${total} mérite un coup d’œil`
        : `${n} contrôles sur ${total} méritent un coup d’œil`,
    lastRun: (date: string) => `Dernière exécution : ${date}`,
    running: 'Exécution des contrôles…',
    runAgain: 'Relancer',
    copyTitle: 'Markdown, prêt à coller dans un ticket',
    copy: 'Copier le rapport',
    copied: 'Copié',
  },

  errors: {
    failed: (reason: string) => `Échec du diagnostic. ${reason}`,
    copyFailed: 'Copie impossible — votre navigateur a refusé l’accès au presse-papiers.',
  },

  report: {
    heading: 'Diagnostic Immich Folio',
    version: (version: string) => `Version ${version}`,
  },

  vitals: {
    aria: 'Vue d’ensemble',
    immich: 'Immich',
    connected: 'Connecté',
    disconnected: 'Déconnecté',
    config: 'Configuration',
    valid: 'Valide',
    invalid: 'Non valide',
    notSetUp: 'Non configurée',
    backups: 'Sauvegardes',
    latest: (date: string) => `dernière : ${date}`,
    noneYet: 'aucune pour l’instant',
    version: 'Version',
    available: (version: string) => `${version} disponible`,
    upToDate: 'à jour',
  },

  needsAttention: 'À traiter',

  storage: {
    title: 'Stockage & cache',
    backupsTitle: (n: number) =>
      `${n} ${isOne(n) ? 'sauvegarde de configuration' : 'sauvegardes de configuration'}`,
    backupsDetail: 'Écrites avant chaque enregistrement dans l’administration, dix par fichier.',
    manageBackups: 'Gérer les sauvegardes',
    cacheTitle: (n: number) =>
      `Le cache en mémoire contient ${n} ${isOne(n) ? 'élément' : 'éléments'}`,
    cacheDetail:
      'Listes d’albums et métadonnées des photos venant d’Immich. Recharger vide le cache et relit la configuration ; les prochains affichages sont plus lents, rien de plus.',
    diskCacheOffTitle: 'Le cache d’images sur disque est désactivé',
    diskCacheOffDetail:
      'Définissez CACHE_DIR pour conserver les miniatures et aperçus sur le disque après un redémarrage.',
    diskCacheTitle: (entries: number, usedMb: string, maxMb: string) =>
      `${entries} ${isOne(entries) ? 'image en cache' : 'images en cache'} sur disque (${usedMb} / ${maxMb} Mo)`,
    diskCacheDetail: (hits: number, misses: number) =>
      hits + misses > 0
        ? `Taux de succès de ${Math.round((hits / (hits + misses)) * 100)} % (${hits} hits, ${misses} misses). Vidé avec le cache mémoire lors du rechargement.`
        : 'Miniatures et aperçus mis en cache sur disque. Vidé avec le cache mémoire lors du rechargement.',
    diskCachePrewarming: (warmed: number, queued: number) =>
      `Préchauffage en arrière-plan (${warmed} chargées, ${queued} en attente).`,
    diskCachePrewarmed: (warmed: number, skipped: number) =>
      `Dernier préchauffage : ${warmed} chargées, ${skipped} déjà en cache.`,
    diskCachePrewarmFailed: (failed: number) => `${failed} échec(s) pendant le préchauffage.`,
    clearing: 'Rechargement…',
    clearCache: 'Recharger',
    clearCacheSuccess: 'Cache vidé et configuration rechargée.',
    clearCacheFailed: (status: number) => `Impossible de vider le cache (HTTP ${status}).`,
    clearCacheNetworkError: 'Impossible de joindre le serveur pour vider le cache.',
  },

  uploadLogs: {
    title: 'Envois des invités',
    summaryTitle: (succeeded: number, duplicates: number, failed: number) =>
      `Envois des invités : ${succeeded} envoyés, ${duplicates} doublons, ${failed} échoués`,
    emptyDetail: 'Aucune erreur d’envoi enregistrée depuis le démarrage du serveur.',
    recentDetail: (shown: number) =>
      `Affichage des ${shown} dernière(s) tentative(s) échouée(s) en mémoire. Les journaux complets sont aussi écrits sur stdout/stderr du conteneur.`,
    showLog: 'Afficher les erreurs',
    hideLog: 'Masquer les erreurs',
    clear: 'Vider le journal',
    clearing: 'Suppression…',
    clearSuccess: 'Journal des envois vidé.',
    clearFailed: (status: number) => `Impossible de vider le journal (HTTP ${status}).`,
    clearNetworkError: 'Impossible de joindre le serveur pour vider le journal des envois.',
    networkError: 'Réseau',
    reportHeading: 'Erreurs récentes d’envoi des invités',
  },

  banner: {
    heading: 'Diagnostic admin : page chargée avec 0 photo',
    leadPath: (path: string) => `La page ${path} est active dans la configuration de votre galerie`,
    leadAlbums: (count: number) =>
      ` avec ${count} ${isOne(count) ? 'album configuré' : 'albums configurés'}`,
    leadEnd: ', mais Immich n’a renvoyé aucun album ni média accessible.',
    checklistTitle: 'Causes possibles & vérifications :',
    causeVisibilityTitle: 'Accès à l’album dans Immich :',
    causeVisibilityDetail:
      'Vérifiez que les albums configurés existent toujours dans Immich et sont lisibles avec la clé API actuelle.',
    causeCacheTitle: 'Délai de cache :',
    causeCacheDetail:
      'Si vous venez d’ajouter l’album ou de modifier les droits, utilisez « Recharger sans cache » ci-dessous.',
    causeUuidTitle: 'UUID de l’album :',
    causeUuidDetail:
      'Vérifiez dans l’éditeur de pages que l’UUID correspond bien à l’ID d’album Immich.',
    reloadFresh: 'Recharger sans cache (?fresh=1)',
    openPages: 'Ouvrir l’éditeur de pages',
    backToGallery: 'Retour à la galerie',
    reasonAlbumNotFound: (albumSlug: string) =>
      `L’album « ${albumSlug} » est introuvable ou n’a renvoyé aucun média depuis Immich.`,
    reasonSingleAlbumEmpty: (albumName: string) =>
      `L’album unique « ${albumName} » est introuvable ou a renvoyé 0 média.`,
    reasonStandaloneNotFound: (slug: string) =>
      `Le slug d’album autonome « ${slug} » est introuvable parmi les albums Immich publiés.`,
  },
};
