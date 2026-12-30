import type { AdminDictionary } from '../index';

/**
 * The sidebar's "Visitors" group: the contact form inbox, client proofing
 * links and the view counts.
 */
export const visitors: AdminDictionary['visitors'] = {
  /** The page header's kicker above each of the three screens. */
  kicker: 'Bezoekers',
  refresh: 'Vernieuwen',

  messages: {
    title: 'Berichten',
    unread: (n: number) => `${n} ongelezen`,
    description: (days: number) =>
      `Verstuurd via het contactformulier op /contact. Opgeslagen op deze server en na ${days} ${days === 1 ? 'dag' : 'dagen'} verwijderd.`,
    /** `{link}` is a link labelled with `formOffLink`. */
    formOff: 'Het contactformulier staat uit, dus er komen geen nieuwe berichten binnen. {link}.',
    formOffLink: 'Zet het aan onder Instellingen → Juridisch',
    noNotify: 'Er is geen melding ingesteld, dus nieuwe berichten verschijnen alleen hier. {link}.',
    noNotifyLink: 'Voeg een ntfy-URL toe onder Instellingen → Juridisch',
    empty: 'Geen berichten.',
    /** Read out after the sender's name by screen readers. */
    unreadMarker: ' (ongelezen)',
    reply: 'Per e-mail antwoorden',
    markUnread: 'Als ongelezen markeren',
    delete: 'Verwijderen',
    deleteTitle: (name: string) => `Het bericht van ${name} verwijderen?`,
    deleteMessage: 'Het wordt van deze server verwijderd en kan niet worden teruggezet.',
    deleteFailed: (status: number) => `Verwijderen mislukt (HTTP ${status}).`,
    filterLabel: 'Berichten filteren',
    filterAll: (n: number) => `Alle (${n})`,
    filterUnread: (n: number) => `Ongelezen (${n})`,
    markAllRead: 'Alles als gelezen markeren',
    markAllReadFailed: (status: number) => `Alles als gelezen markeren mislukt (HTTP ${status}).`,
    noUnread: 'Geen ongelezen berichten.',
    copyEmail: 'E-mail kopiëren',
    emailCopied: 'E-mail gekopieerd',
    copyEmailPrompt: 'E-mailadres kopiëren:',
    /** The reply mail's subject line, prefilled in the owner's mail client. */
    replySubject: 'Re: je bericht',
    /** Introduces the quoted original in the reply mail. */
    replyQuote: (name: string) => `${name} schreef:`,
  },

  proofing: {
    title: 'Klantselectie',
    description:
      'Een privélink per klant. Keuzes worden meteen opgeslagen; je ziet ze hier zodra de klant de selectie verstuurt.',
    /** `{env}` is the PROOFING_WEBHOOK_URL variable name. */
    webhookTip:
      'Tip: stel {env} in om een melding te krijgen (Discord, Slack, Gotify, n8n, …) wanneer een klant een selectie verstuurt.',
    empty: 'Nog geen klantlinks.',
    states: {
      open: 'Open',
      submitted: 'Verstuurd',
      expired: 'Verlopen',
    },
    downloads: {
      none: 'Geen downloads',
      selection: 'Selectie als ZIP',
      album: 'Heel album als ZIP',
    },
    clusteringModes: {
      auto: 'Standaard (Alle foto’s eerst, tabblad Etappes beschikbaar)',
      always: 'Altijd reisetappes tonen',
      off: 'Uit (eenvoudig raster)',
    },
    create: {
      title: 'Nieuwe klantlink',
      client: 'Klant',
      clientPlaceholder: 'Sanne & Bram',
      album: 'Album',
      chooseAlbum: 'Kies een Immich-album…',
      loadingAlbums: 'Albums laden…',
      validUntil: 'Geldig tot (optioneel)',
      downloads: 'Downloads',
      limit: 'Downloadlimiet (optioneel)',
      unlimited: 'Onbeperkt',
      reviewers: 'Reviewers (optioneel, kommagescheiden)',
      reviewersPlaceholder: 'Sanne, Bram',
      presetLabel: 'Sessiemodus',
      presetSelection: 'Fotoboek / selectie',
      presetSelectionDesc:
        'Kies favorieten uit een bestaand album — met optionele stemmen van meerdere reviewers, consensusfilters, bewerkmarkeringen, notities en Lightroom/JSON-export.',
      presetEvent: 'Evenement / gastuploads',
      presetEventDesc:
        'Eén gedeeld Immich-album waarin gasten foto’s en video’s onder hun naam uploaden, filteren op plek of bijdrager en originelen downloaden — zonder stemmen of vergrendeling.',
      allowOpenGuests: 'Gasten mogen hun eigen naam invullen (geen vaste lijst)',
      allowSubmit: 'Gasten mogen de selectie indienen en vergrendelen',
      collectShareLabel: 'Gedeelde upload-albumlink',
      collectDetectedLabel: 'Gedetecteerde Immich-uploadalbums',
      collectShareHint:
        'Plak één gedeelde Immich-link met “Uploaden toestaan”. Gasten uploaden direct naar dit album zonder apart selectiealbum.',
      collectChangeAlbum: 'Wijzigen',
      collectTitleLabel: 'Titel van het event',
      collectTitlePlaceholder: 'bijv. Oud & Nieuw 2026',
      collectGuestUploadsDisabled:
        'Gastuploads staan uit in Instellingen → Algemeen. Zet ze daar aan om een verzamelalbum te maken.',
      pin: 'Toegangscode / wachtwoord (optioneel)',
      pinPlaceholder: 'Min. 4 tekens…',
      clustering: 'Reisclustering',
      creating: 'Aanmaken…',
      submit: 'Link aanmaken',
    },
    card: {
      albumMissing: 'Album niet gevonden in Immich',
      /** `of` is null when the album's size is unknown. */
      selected: (n: number, of: number | null) =>
        of === null ? `${n} geselecteerd` : `${n} van ${of} geselecteerd`,
      created: (date: string) => `aangemaakt op ${date}`,
      validUntil: (date: string) => `geldig tot ${date}`,
      /** `limit` is null when downloads are unlimited. */
      downloadsUsed: (used: number, limit: number | null) =>
        limit === null ? `${used} gebruikt` : `${used} / ${limit} gebruikt`,
      submitted: (date: string) => `verstuurd op ${date}`,
      copied: 'Gekopieerd',
      copyLink: 'Link kopiëren',
      copyInvite: 'Uitnodiging kopiëren',
      openGuestsBadge: 'Open gasten',
      noSubmitBadge: 'Open verzameling',
      inviteSelectionText: (url: string) =>
        `Kies hier samen jullie favoriete foto’s uit:\n${url}\n\nKies je naam en tik op het boekicoon — alles wordt automatisch opgeslagen.`,
      inviteEventText: (url: string, uploadUrl: string) =>
        `Bekijk en deel de evenementfoto’s hier:\n${url}\n\nUpload direct je eigen foto’s:\n${uploadUrl}`,
      /** Label of the browser prompt shown when the clipboard is unavailable. */
      copyPrompt: 'Kopiëren:',
      collectModeBadge: 'Verzamelalbum',
      manage: 'Beheren',
      collectPhotoCount: (n: number | null) =>
        n === null ? 'Foto’s' : `${n} ${n === 1 ? 'foto' : 'foto’s'}`,
      open: 'Openen',
      selection: 'Selectie',
      lightroomTitle:
        'Bestandsnamen zonder extensie, gescheiden door komma’s — plak ze in het bestandsnaamfilter van Lightroom of Capture One om ook de RAW-bestanden te vinden',
      copyLightroom: 'Bestandsnamen kopiëren (Lightroom)',
      reopen: 'Heropenen voor wijzigingen',
      resetDownloads: 'Downloads resetten',
      deleteLink: 'Link verwijderen',
      deleteConfirm: (client: string) =>
        `De link voor ${client} verwijderen? Die werkt dan meteen niet meer.`,
      noPicks: 'Nog geen foto’s geselecteerd.',
      editSettings: 'Instellingen bewerken',
      saveSettings: 'Instellingen opslaan',
      savingSettings: 'Opslaan…',
      cancelEdit: 'Annuleren',
      agreedSummary: (n: number) => `${n} eens`,
      needsEditSummary: (n: number) => `${n} bewerken`,
      commentsSummary: (n: number) => `${n} ${n === 1 ? 'notitie' : 'notities'}`,
      exportPhotobookJson: 'Fotoboek JSON',
      copyNeedsEditLightroom: 'Kopieer ‘Bewerken’ (Lightroom)',
      exportNeedsEditJson: 'Bewerken JSON',
      pinSetPlaceholder: 'Laat leeg om huidige code te behouden',
      clearPin: 'Code verwijderen',
      filterLabel: 'Selectie filteren',
      filterAll: 'Alle',
      filterSelected: 'Geselecteerd',
      filterAgreed: 'Beiden eens',
      filterNeedsEdit: 'Bewerken',
      filterCommented: 'Met notitie',
      filterEmpty: 'Geen foto’s komen overeen met dit filter.',
      noteBadge: 'notitie(s)',
      contributorsTitle: 'Extra en gast-uploadalbums (optioneel)',
      contributorsHint:
        'Voeg extra Immich-albums samen of plak een gedeelde Immich-link met “Uploaden toestaan” zodat gasten eigen foto’s kunnen toevoegen zonder het hoofdalbum te wijzigen.',
      contributorSharePlaceholder: 'Immich-deellink-URL of sleutel…',
      contributorLabelPlaceholder: 'Label (bijv. Julia)',
      contributorVerifyAdd: 'Controleren en toevoegen',
      contributorVerifying: 'Controleren…',
      contributorExtraAlbumSelect: 'Of voeg een bestaand Immich-album samen…',
      contributorUploadBadge: 'Gast-upload',
      contributorReadOnlyBadge: 'Samengevoegd',
      contributorRemove: 'Verwijderen',
      contributorSameAlbumError:
        'Gast-uploads moeten naar een apart Immich-album wijzen, niet naar het hoofdalbum.',
      contributorsSummary: (n: number) => `${n} extra ${n === 1 ? 'deelalbum' : 'deelalbums'}`,
      contributorsReadOnlyTitle: 'Extra gekoppelde albums (optioneel)',
      contributorsReadOnlyHint:
        'Voegt foto’s uit andere Immich-albums samen in deze selectie (alleen-lezen). Schakel voor gast-uploads “Gast-uploads” in onder Instellingen → Algemeen.',
    },
  },

  analytics: {
    title: 'Statistieken',
    description:
      'Paginatellingen zonder cookies, bewaard op deze server. Er worden geen persoonsgegevens verzameld.',
    /** `{title}` is `disabledTitle`, shown bold; `{where}` is `disabledWhere`, in italics. */
    disabled:
      '{title} Er worden geen nieuwe weergaven van bezoekers geregistreerd. Je kunt het tellen altijd weer inschakelen onder {where}.',
    disabledTitle: 'Het bijhouden van statistieken staat momenteel uit.',
    disabledWhere: 'Instellingen → Algemeen',
    totalViews: 'Totaal aantal paginaweergaven',
    lifetime: 'Totaal sinds het begin',
    activeDays: 'Bijgehouden actieve dagen',
    daysRecorded: 'Geregistreerde dagen',
    devices: 'Desktop vs. mobiel',
    deviceSplit: 'Verdeling over apparaten',
    noVisitsYet: 'Nog geen bezoeken',
    dailyTrend: 'Dagelijks verkeer (laatste 14 dagen)',
    /** Tooltip on one bar of the chart. */
    dayViews: (date: string, n: number) => `${date}: ${n} ${n === 1 ? 'weergave' : 'weergaven'}`,
    noViews:
      'Nog geen paginaweergaven geregistreerd. Bezoek pagina’s van je portfolio om het tellen te starten!',
    topPages: 'Meest bezochte pagina’s',
    noPages: 'Nog geen pagina’s geregistreerd.',
    pageViews: (n: number) => `${n} ${n === 1 ? 'weergave' : 'weergaven'}`,
  },
};
