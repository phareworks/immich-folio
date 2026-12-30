import type { AdminDictionary } from '../index';

// CLDR: French puts 0 in the singular, unlike English.
const isOne = (n: number) => n <= 1;

/**
 * The sidebar's "Visitors" group: the contact form inbox, client proofing
 * links and the view counts.
 */
export const visitors: AdminDictionary['visitors'] = {
  /** The page header's kicker above each of the three screens. */
  kicker: 'Visiteurs',
  refresh: 'Actualiser',

  messages: {
    title: 'Messages',
    unread: (n: number) => `${n} ${isOne(n) ? 'non lu' : 'non lus'}`,
    description: (days: number) =>
      `Envoyés via le formulaire de contact sur /contact. Stockés sur ce serveur et supprimés au bout de ${days} ${isOne(days) ? 'jour' : 'jours'}.`,
    /** `{link}` is a link labelled with `formOffLink`. */
    formOff: 'Le formulaire de contact est désactivé, aucun nouveau message n’arrive donc. {link}.',
    formOffLink: 'Activez-le dans Paramètres → Mentions légales',
    noNotify:
      'Aucune notification n’est configurée, les nouveaux messages n’apparaissent donc qu’ici. {link}.',
    noNotifyLink: 'Ajoutez une URL ntfy dans Paramètres → Mentions légales',
    empty: 'Aucun message.',
    /** Read out after the sender's name by screen readers. */
    unreadMarker: ' (non lu)',
    reply: 'Répondre par e-mail',
    markUnread: 'Marquer comme non lu',
    delete: 'Supprimer',
    deleteTitle: (name: string) => `Supprimer le message de ${name} ?`,
    deleteMessage: 'Il est supprimé de ce serveur et ne peut pas être restauré.',
    deleteFailed: (status: number) => `Échec de la suppression (HTTP ${status}).`,
    filterLabel: 'Filtrer les messages',
    filterAll: (n: number) => `Tous (${n})`,
    filterUnread: (n: number) => `Non lus (${n})`,
    markAllRead: 'Tout marquer comme lu',
    markAllReadFailed: (status: number) => `Impossible de tout marquer comme lu (HTTP ${status}).`,
    noUnread: 'Aucun message non lu.',
    copyEmail: 'Copier l’e-mail',
    emailCopied: 'E-mail copié',
    copyEmailPrompt: 'Copier l’adresse e-mail :',
    /** The reply mail's subject line, prefilled in the owner's mail client. */
    replySubject: 'Re : votre message',
    /** Introduces the quoted original in the reply mail. */
    replyQuote: (name: string) => `${name} a écrit :`,
  },

  /** Each card is a client's selection (feminine: "créée", "envoyée"). */
  proofing: {
    title: 'Sélection client',
    description:
      'Un lien privé par client. Les choix sont enregistrés au fur et à mesure ; vous les voyez ici une fois la sélection envoyée.',
    /** `{env}` is the PROOFING_WEBHOOK_URL variable name. */
    webhookTip:
      'Astuce : définissez {env} pour être averti (Discord, Slack, Gotify, n8n, …) lorsqu’un client envoie sa sélection.',
    empty: 'Aucun lien client pour le moment.',
    states: {
      open: 'Ouverte',
      submitted: 'Envoyée',
      expired: 'Expirée',
    },
    downloads: {
      none: 'Aucun téléchargement',
      selection: 'Sélection en ZIP',
      album: 'Album complet en ZIP',
    },
    clusteringModes: {
      auto: 'Par défaut (Toutes les photos d’abord, onglet Étapes disponible)',
      always: 'Toujours afficher les étapes',
      off: 'Désactivé (grille simple)',
    },
    create: {
      title: 'Nouveau lien client',
      client: 'Client',
      clientPlaceholder: 'Camille & Louis',
      album: 'Album',
      chooseAlbum: 'Choisissez un album Immich…',
      loadingAlbums: 'Chargement des albums…',
      validUntil: 'Valable jusqu’au (facultatif)',
      downloads: 'Téléchargements',
      limit: 'Limite de téléchargements (facultatif)',
      unlimited: 'Illimité',
      reviewers: 'Participants (facultatif, séparés par des virgules)',
      reviewersPlaceholder: 'Camille, Louis',
      presetLabel: 'Mode de session',
      presetSelection: 'Livre photo / sélection',
      presetSelectionDesc:
        'Sélectionnez des favoris dans un album existant — votes multi-participants, filtres de consensus, drapeaux de retouche, notes et export Lightroom/JSON en option.',
      presetEvent: 'Événement / envois invités',
      presetEventDesc:
        'Un album Immich partagé où les invités déposent photos et vidéos sous leur nom, parcourent par lieu ou contributeur et téléchargent les originaux — sans vote ni verrouillage.',
      allowOpenGuests: 'Autoriser les invités à saisir leur nom (sans liste fixe)',
      allowSubmit: 'Autoriser les invités à soumettre et verrouiller la sélection',
      collectShareLabel: 'Lien partagé de l’album de dépôt',
      collectDetectedLabel: 'Albums Immich avec téléversement détectés',
      collectShareHint:
        'Collez un lien partagé Immich avec « Autoriser le téléversement ». Les invités envoient directement leurs photos dans cet album.',
      collectChangeAlbum: 'Modifier',
      collectTitleLabel: 'Titre de l’événement',
      collectTitlePlaceholder: 'ex. Nouvel An 2026',
      collectGuestUploadsDisabled:
        'Les envois invités sont désactivés dans Paramètres → Général. Activez-les pour créer un album collectif.',
      pin: 'Code PIN / mot de passe (facultatif)',
      pinPlaceholder: 'Min. 4 caractères…',
      clustering: 'Regroupement par étape',
      creating: 'Création…',
      submit: 'Créer le lien',
    },
    card: {
      albumMissing: 'Album introuvable dans Immich',
      /** `of` is null when the album's size is unknown. */
      selected: (n: number, of: number | null) => {
        const word = isOne(n) ? 'sélectionnée' : 'sélectionnées';
        return of === null ? `${n} ${word}` : `${n} sur ${of} ${word}`;
      },
      created: (date: string) => `créée le ${date}`,
      validUntil: (date: string) => `valable jusqu’au ${date}`,
      /** `limit` is null when downloads are unlimited. */
      downloadsUsed: (used: number, limit: number | null) => {
        const word = isOne(used) ? 'utilisé' : 'utilisés';
        return limit === null ? `${used} ${word}` : `${used} / ${limit} ${word}`;
      },
      submitted: (date: string) => `envoyée le ${date}`,
      copied: 'Copié',
      copyLink: 'Copier le lien',
      copyInvite: 'Copier l’invitation',
      openGuestsBadge: 'Invités libres',
      noSubmitBadge: 'Collecte ouverte',
      inviteSelectionText: (url: string) =>
        `Choisissez vos photos préférées ensemble ici :\n${url}\n\nSélectionnez votre nom et appuyez sur l’icône de livre — tout est enregistré automatiquement.`,
      inviteEventText: (url: string, uploadUrl: string) =>
        `Consultez et partagez les photos de l’événement ici :\n${url}\n\nImportez vos propres photos directement :\n${uploadUrl}`,
      /** Label of the browser prompt shown when the clipboard is unavailable. */
      copyPrompt: 'Copier :',
      collectModeBadge: 'Collecte',
      manage: 'Gérer',
      collectPhotoCount: (n: number | null) =>
        n === null ? 'Photos' : `${n} ${n === 1 ? 'photo' : 'photos'}`,
      open: 'Ouvrir',
      selection: 'Sélection',
      lightroomTitle:
        'Noms de fichiers sans extension, séparés par des virgules — à coller dans le filtre de nom de fichier de Lightroom ou de Capture One pour retrouver aussi les fichiers RAW',
      copyLightroom: 'Copier les noms de fichiers (Lightroom)',
      reopen: 'Rouvrir pour modification',
      resetDownloads: 'Réinitialiser les téléchargements',
      deleteLink: 'Supprimer le lien',
      deleteConfirm: (client: string) =>
        `Supprimer le lien de ${client} ? Il cesse de fonctionner immédiatement.`,
      noPicks: 'Aucune photo sélectionnée pour le moment.',
      editSettings: 'Modifier les paramètres',
      saveSettings: 'Enregistrer',
      savingSettings: 'Enregistrement…',
      cancelEdit: 'Annuler',
      agreedSummary: (n: number) => `${n} ${isOne(n) ? 'unanime' : 'unanimes'}`,
      needsEditSummary: (n: number) => `${n} à retoucher`,
      commentsSummary: (n: number) => `${n} ${isOne(n) ? 'remarque' : 'remarques'}`,
      exportPhotobookJson: 'Livre photo JSON',
      copyNeedsEditLightroom: 'Copier « À retoucher » (Lightroom)',
      exportNeedsEditJson: 'À retoucher JSON',
      pinSetPlaceholder: 'Laisser vide pour conserver le PIN',
      clearPin: 'Supprimer le PIN',
      filterLabel: 'Filtrer les photos',
      filterAll: 'Toutes',
      filterSelected: 'Sélectionnées',
      filterAgreed: 'Accord commun',
      filterNeedsEdit: 'À retoucher',
      filterCommented: 'Avec notes',
      filterEmpty: 'Aucune photo ne correspond à ce filtre.',
      noteBadge: 'remarque(s)',
      contributorsTitle: 'Albums supplémentaires et d’envoi (facultatif)',
      contributorsHint:
        'Fusionnez d’autres albums Immich ou collez un lien partagé Immich avec « Autoriser l’envoi » pour laisser les invités ajouter des photos sans modifier l’album principal.',
      contributorSharePlaceholder: 'URL ou clé du lien partagé Immich…',
      contributorLabelPlaceholder: 'Libellé (ex. Julia)',
      contributorVerifyAdd: 'Vérifier et ajouter',
      contributorVerifying: 'Vérification…',
      contributorExtraAlbumSelect: 'Ou fusionner un autre album Immich…',
      contributorUploadBadge: 'Envoi invité',
      contributorReadOnlyBadge: 'Fusionné',
      contributorRemove: 'Retirer',
      contributorSameAlbumError:
        'L’envoi invité doit cibler un album Immich séparé et non l’album principal.',
      contributorsSummary: (n: number) =>
        `${n} ${n === 1 ? 'album supplémentaire' : 'albums supplémentaires'}`,
      contributorsReadOnlyTitle: 'Albums supplémentaires liés (optionnel)',
      contributorsReadOnlyHint:
        'Fusionne des photos d’autres albums Immich dans cette sélection (lecture seule). Pour autoriser les dépôts d’invités, activez « Envois d’invités » dans Réglages → Général.',
    },
  },

  analytics: {
    title: 'Statistiques',
    description:
      'Comptage des pages vues sans cookies, conservé sur ce serveur. Aucune donnée personnelle n’est collectée.',
    /** `{title}` is `disabledTitle`, shown bold; `{where}` is `disabledWhere`, in italics. */
    disabled:
      '{title} Aucune nouvelle vue n’est enregistrée. Vous pouvez réactiver le suivi à tout moment sous {where}.',
    disabledTitle: 'Le suivi des statistiques est actuellement désactivé.',
    disabledWhere: 'Paramètres → Général',
    totalViews: 'Total des pages vues',
    lifetime: 'Cumul depuis le début',
    activeDays: 'Jours actifs suivis',
    daysRecorded: 'Jours enregistrés',
    devices: 'Ordinateur ou mobile',
    deviceSplit: 'Répartition par appareil',
    noVisitsYet: 'Aucune visite pour l’instant',
    dailyTrend: 'Évolution quotidienne du trafic (14 derniers jours)',
    /** Tooltip on one bar of the chart. */
    dayViews: (date: string, n: number) => `${date} : ${n} ${isOne(n) ? 'vue' : 'vues'}`,
    noViews:
      'Aucune page vue enregistrée pour le moment. Visitez les pages du portfolio pour lancer le suivi !',
    topPages: 'Pages les plus visitées',
    noPages: 'Aucune page enregistrée pour le moment.',
    pageViews: (n: number) => `${n} ${isOne(n) ? 'vue' : 'vues'}`,
  },
};
