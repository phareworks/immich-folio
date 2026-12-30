import type { AdminDictionary } from '../index';

// CLDR: French puts 0 in the singular, unlike English.
const isOne = (n: number) => n <= 1;

/** The help page and the backup dialog. */
export const system: AdminDictionary['system'] = {
  help: {
    kicker: 'Système',
    title: 'Aide',
    description: 'Ce que votre portfolio sait faire sans bouton dédié.',
    viewer: 'Visionneuse d’images',
    /** `{question}` and `{h}` are the two keys, drawn as keycaps. */
    viewerIntro:
      'Les touches qu’un visiteur peut utiliser dans la visionneuse. Il n’y a volontairement pas de barre d’outils pour elles — une commande affichée en permanence sur une photographie coûte quelque chose à chaque visiteur — mais les visiteurs peuvent afficher la même liste avec {question} ou {h}.',
    /**
     * When a conditional key is absent, keyed by the shortcut's label key in
     * `lib/lightboxShortcuts.ts`. The shortcut names themselves come from the
     * visitor dictionary of the panel's language.
     */
    notes: {
      shortcutInfo:
        'Masqué lorsque tous les groupes EXIF sont désactivés, ainsi que dans les articles du journal.',
      shortcutFullscreen:
        'Absent des navigateurs sans plein écran d’élément, comme Safari sur iPhone.',
      shortcutSlideshow:
        'Passe de désactivé à 3 s, 5 s, 10 s, puis revient à désactivé. Une flèche ou un balayage l’arrête.',
      shortcutCopyLink:
        'Copie un lien stable vers la photo affichée — il reste valide même si l’album est réorganisé.',
      shortcutDownload:
        'Uniquement pour les albums dont les téléchargements d’originaux sont activés dans Pages › Détails de l’album.',
      shortcutZoom:
        'Uniquement là où le zoom est activé (paramètres, page ou album) et si la photo a une source en pleine résolution.',
      shortcutZoomReset:
        'Revient à la photo entière. Esc fait de même avant de fermer la visionneuse.',
      shortcutBookVote: 'Uniquement dans une session de sélection client (/proof/<token>).',
      shortcutNeedsEdit: 'Uniquement dans une session de sélection client (/proof/<token>).',
      shortcutComment: 'Uniquement dans une session de sélection client (/proof/<token>).',
    },
    proofingTitle: 'Liens de sélection et de collecte',
    proofingIntro:
      'Les liens privés sous Visiteurs › Sélection couvrent deux usages distincts — choisissez le mode lors de la création :',
    proofingModes: {
      selectionTitle: 'Livre photo / sélection',
      selectionDesc:
        'Partagez un album existant pour une remise client ou un livre photo commun. Chaque participant vote séparément, compare les choix communs, signale les retouches, laisse des notes et exporte des listes Lightroom ou JSON.',
      collectTitle: 'Événement / envois invités',
      collectDesc:
        'Transformez un unique album Immich partagé en galerie collective épurée pour un voyage, un mariage ou une fête. Les invités saisissent leur nom, envoient photos et vidéos, parcourent par étape ou personne et téléchargent les originaux.',
    },
    proofingSetupTitle: 'Configuration des envois invités',
    proofingSetupSteps: [
      'Dans Immich, créez un lien partagé pour l’album cible avec « Autoriser le téléversement » activé.',
      'Dans Immich Folio, activez les envois invités dans Paramètres › Général (ou définissez PROOFING_ALLOW_GUEST_UPLOADS=true).',
      'Sous Visiteurs › Sélection, choisissez Événement / envois invités : les albums Immich compatibles s’affichent en raccourcis 1 clic. Partagez le lien ou le lien direct ?upload=1.',
    ],
    diagnostics: 'Diagnostics',
    /** `{tab}` is the sidebar entry's name (`diagnosticsTab`), shown bold. */
    diagnosticsIntro:
      'Vérifie ce qui échoue sans bruit — un mauvais nombre de proxys, un ID d’album supprimé, un mot de passe en clair, un album qu’Immich ne considère pas comme partagé. Ouvrez-le depuis {tab} dans la barre latérale ; le badge d’état sous le menu indique toujours d’un coup d’œil si quelque chose demande votre attention.',
    diagnosticsTab: 'Diagnostics',
  },

  backups: {
    title: 'Historique & restauration des sauvegardes',
    subtitle:
      'Restaurez une version antérieure de vos pages, de vos paramètres, de la page À propos, du journal ou des pages de contenu — y compris des articles du journal et des pages supprimés.',
    /** One tab per kind of file; `files` names it in the empty state, after "pour". */
    tabs: {
      gallery: 'Galerie',
      settings: 'Paramètres',
      about: 'À propos',
      privacy: 'Confidentialité',
      journal: 'Journal',
      pages: 'Pages de contenu',
    },
    files: {
      gallery: 'gallery.yaml',
      settings: 'settings.yaml',
      about: 'about.md',
      privacy: 'privacy.md',
      journal: 'les articles du journal',
      pages: 'les pages de contenu',
    },
    tabLabel: (label: string, n: number) => `${label} (${n})`,
    restoreFailed: 'Échec de la restauration de la sauvegarde',
    restoreError: 'Erreur lors de la restauration de la sauvegarde',
    restoredPage: (slug: string) => `Page « ${slug} » restaurée.`,
    restoredEntry: (slug: string) => `Article du journal « ${slug} » restauré.`,
    restored: (file: string) => `Sauvegarde restaurée avec succès ! (${file})`,
    confirmTitle: 'Confirmer la restauration',
    /** `{file}` is the backup's file name, set in code. */
    confirmBody:
      'Voulez-vous vraiment restaurer {file} ? Un instantané de sécurité de l’état actuel sera créé automatiquement avant le retour en arrière.',
    restoring: 'Restauration…',
    restoreNow: 'Oui, restaurer maintenant',
    loading: 'Chargement des sauvegardes…',
    empty: (what: string) => `Pas encore de sauvegarde pour ${what}`,
    /** Badge on a deleted page or journal entry. */
    deleted: 'Supprimé',
    deletedTitle: 'Instantané pris lors de la suppression',
    preRestore: 'Avant restauration',
    preRestoreTitle: 'Instantané de sécurité pris avant une restauration',
    restore: 'Restaurer',
    hideOlder: 'Masquer les sauvegardes plus anciennes',
    showOlder: (n: number) =>
      `Afficher ${n} ${isOne(n) ? 'sauvegarde plus ancienne' : 'sauvegardes plus anciennes'}`,
  },
};
