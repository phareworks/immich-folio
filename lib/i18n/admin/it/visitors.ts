import type { AdminDictionary } from '../index';

/**
 * The sidebar's "Visitors" group: the contact form inbox, client proofing
 * links and the view counts.
 */
export const visitors: AdminDictionary['visitors'] = {
  /** The page header's kicker above each of the three screens. */
  kicker: 'Visitatori',
  refresh: 'Aggiorna',

  messages: {
    title: 'Messaggi',
    unread: (n: number) => `${n} ${n === 1 ? 'non letto' : 'non letti'}`,
    description: (days: number) =>
      `Inviati tramite il modulo di contatto su /contact. Salvati su questo server ed eliminati dopo ${days} ${days === 1 ? 'giorno' : 'giorni'}.`,
    /** `{link}` is a link labelled with `formOffLink`. */
    formOff: 'Il modulo di contatto è disattivato, quindi non arrivano nuovi messaggi. {link}.',
    formOffLink: 'Attivalo in Impostazioni → Note legali',
    noNotify:
      'Non è configurata alcuna notifica, quindi i nuovi messaggi compaiono solo qui. {link}.',
    noNotifyLink: 'Aggiungi un URL ntfy in Impostazioni → Note legali',
    empty: 'Nessun messaggio.',
    /** Read out after the sender's name by screen readers. */
    unreadMarker: ' (non letto)',
    reply: 'Rispondi via e-mail',
    markUnread: 'Segna come non letto',
    delete: 'Elimina',
    deleteTitle: (name: string) => `Eliminare il messaggio di ${name}?`,
    deleteMessage: 'Viene rimosso da questo server e non può essere ripristinato.',
    deleteFailed: (status: number) => `Eliminazione non riuscita (HTTP ${status}).`,
    filterLabel: 'Filtra messaggi',
    filterAll: (n: number) => `Tutti (${n})`,
    filterUnread: (n: number) => `Non letti (${n})`,
    markAllRead: 'Segna tutti come letti',
    markAllReadFailed: (status: number) => `Impossibile segnare tutti come letti (HTTP ${status}).`,
    noUnread: 'Nessun messaggio non letto.',
    copyEmail: 'Copia e-mail',
    emailCopied: 'E-mail copiata',
    copyEmailPrompt: 'Copia indirizzo e-mail:',
    /** The reply mail's subject line, prefilled in the owner's mail client. */
    replySubject: 'Re: il tuo messaggio',
    /** Introduces the quoted original in the reply mail. */
    replyQuote: (name: string) => `${name} ha scritto:`,
  },

  proofing: {
    title: 'Selezioni dei clienti',
    description:
      'Un link privato per ogni cliente. Le scelte vengono salvate man mano; le vedi qui quando il cliente invia la selezione.',
    /** `{env}` is the PROOFING_WEBHOOK_URL variable name. */
    webhookTip:
      'Suggerimento: imposta {env} per ricevere una notifica (Discord, Slack, Gotify, n8n, …) quando un cliente invia la selezione.',
    empty: 'Ancora nessun link per i clienti.',
    /** The link's state (masculine: «il link»). */
    states: {
      open: 'Aperto',
      submitted: 'Inviato',
      expired: 'Scaduto',
    },
    downloads: {
      none: 'Nessun download',
      selection: 'Selezione in ZIP',
      album: 'Album intero in ZIP',
    },
    clusteringModes: {
      auto: 'Predefinito (Tutte le foto prima, scheda Tappe disponibile)',
      always: 'Mostra sempre le tappe del viaggio',
      off: 'Disattivato (griglia semplice)',
    },
    create: {
      title: 'Nuovo link per un cliente',
      client: 'Cliente',
      clientPlaceholder: 'Anna e Luca',
      album: 'Album',
      chooseAlbum: 'Scegli un album di Immich…',
      loadingAlbums: 'Caricamento degli album…',
      validUntil: 'Valido fino al (facoltativo)',
      downloads: 'Download',
      limit: 'Limite di download (facoltativo)',
      unlimited: 'Illimitati',
      reviewers: 'Revisori (facoltativo, separati da virgola)',
      reviewersPlaceholder: 'Anna, Luca',
      presetLabel: 'Modalità sessione',
      presetSelection: 'Fotolibro / selezione',
      presetSelectionDesc:
        'Scegli i preferiti da un album esistente — con voti multi-revisore, filtri di consenso, avvisi di ritocco, note ed esportazione Lightroom/JSON.',
      presetEvent: 'Evento / foto ospiti',
      presetEventDesc:
        'Un unico album Immich condiviso in cui gli ospiti caricano foto e video col proprio nome, sfogliano per luogo o autore e scaricano gli originali — senza voti né blocco.',
      allowOpenGuests: 'Consenti agli ospiti di inserire il proprio nome (senza lista fissa)',
      allowSubmit: 'Consenti agli ospiti di inviare e bloccare la selezione',
      collectShareLabel: 'Link condiviso album caricamenti',
      collectDetectedLabel: 'Album Immich con caricamento rilevati',
      collectShareHint:
        'Incolla un link condiviso Immich con “Consenti caricamento”. Gli ospiti caricano direttamente in questo album.',
      collectChangeAlbum: 'Cambia',
      collectTitleLabel: 'Titolo dell’evento',
      collectTitlePlaceholder: 'es. Capodanno 2026',
      collectGuestUploadsDisabled:
        'I caricamenti ospiti sono disattivati in Impostazioni → Generale. Abilitali per creare un album condiviso.',
      pin: 'PIN / password di accesso (facoltativo)',
      pinPlaceholder: 'Min. 4 caratteri…',
      clustering: 'Raggruppamento tappe',
      creating: 'Creazione…',
      submit: 'Crea link',
    },
    card: {
      albumMissing: 'Album non trovato in Immich',
      /** `of` is null when the album's size is unknown. */
      selected: (n: number, of: number | null) =>
        `${of === null ? n : `${n} su ${of}`} ${n === 1 ? 'selezionata' : 'selezionate'}`,
      created: (date: string) => `creato il ${date}`,
      validUntil: (date: string) => `valido fino al ${date}`,
      /** `limit` is null when downloads are unlimited. */
      downloadsUsed: (used: number, limit: number | null) =>
        `${limit === null ? used : `${used} / ${limit}`} ${used === 1 ? 'usato' : 'usati'}`,
      submitted: (date: string) => `inviato il ${date}`,
      copied: 'Copiato',
      copyLink: 'Copia link',
      copyInvite: 'Copia invito',
      openGuestsBadge: 'Ospiti liberi',
      noSubmitBadge: 'Raccolta aperta',
      inviteSelectionText: (url: string) =>
        `Scegliete insieme le vostre foto preferite qui:\n${url}\n\nScegliete il vostro nome e toccate l’icona del libro — tutto si salva automaticamente.`,
      inviteEventText: (url: string, uploadUrl: string) =>
        `Guardate e condividete le foto dell’evento qui:\n${url}\n\nCaricate direttamente le vostre foto:\n${uploadUrl}`,
      /** Label of the browser prompt shown when the clipboard is unavailable. */
      copyPrompt: 'Copia:',
      collectModeBadge: 'Raccolta',
      manage: 'Gestisci',
      collectPhotoCount: (n: number | null) => (n === null ? 'Foto' : `${n} foto`),
      open: 'Apri',
      selection: 'Selezione',
      lightroomTitle:
        'Nomi dei file senza estensione, separati da virgole: incollali nel filtro per nome file di Lightroom o di Capture One per trovare anche i file RAW',
      copyLightroom: 'Copia i nomi dei file (Lightroom)',
      reopen: 'Riapri per modifiche',
      resetDownloads: 'Azzera i download',
      deleteLink: 'Elimina link',
      deleteConfirm: (client: string) =>
        `Eliminare il link per ${client}? Smette subito di funzionare.`,
      noPicks: 'Ancora nessuna foto selezionata.',
      editSettings: 'Modifica impostazioni',
      saveSettings: 'Salva impostazioni',
      savingSettings: 'Salvataggio…',
      cancelEdit: 'Annulla',
      agreedSummary: (n: number) => `${n} in accordo`,
      needsEditSummary: (n: number) => `${n} da ritoccare`,
      commentsSummary: (n: number) => `${n} ${n === 1 ? 'nota' : 'note'}`,
      exportPhotobookJson: 'Fotolibro JSON',
      copyNeedsEditLightroom: 'Copia «Da ritoccare» (Lightroom)',
      exportNeedsEditJson: 'Da ritoccare JSON',
      pinSetPlaceholder: 'Lascia vuoto per mantenere il PIN',
      clearPin: 'Rimuovi PIN',
      filterLabel: 'Filtra selezione',
      filterAll: 'Tutte',
      filterSelected: 'Selezionate',
      filterAgreed: 'Entrambi d’accordo',
      filterNeedsEdit: 'Da ritoccare',
      filterCommented: 'Con note',
      filterEmpty: 'Nessuna foto corrisponde a questo filtro.',
      noteBadge: 'nota/e',
      contributorsTitle: 'Album extra e di caricamento ospiti (opzionale)',
      contributorsHint:
        'Unisci altri album Immich o incolla un link condiviso Immich con «Consenti caricamento» per permettere agli ospiti di caricare foto senza toccare l’album principale.',
      contributorSharePlaceholder: 'URL o chiave del link condiviso Immich…',
      contributorLabelPlaceholder: 'Etichetta (es. Julia)',
      contributorVerifyAdd: 'Verifica e aggiungi',
      contributorVerifying: 'Verifica…',
      contributorExtraAlbumSelect: 'Oppure unisci un altro album Immich…',
      contributorUploadBadge: 'Caricamento ospiti',
      contributorReadOnlyBadge: 'Unito',
      contributorRemove: 'Rimuovi',
      contributorSameAlbumError:
        'Il caricamento ospiti deve usare un album Immich separato, non quello principale.',
      contributorsSummary: (n: number) => `${n} ${n === 1 ? 'album extra' : 'album aggiuntivi'}`,
      contributorsReadOnlyTitle: 'Album aggiuntivi collegati (opzionale)',
      contributorsReadOnlyHint:
        'Unisce le foto di altri album Immich in questa selezione (sola lettura). Per consentire i caricamenti degli ospiti, attiva «Caricamenti degli ospiti» in Impostazioni → Generali.',
    },
  },

  analytics: {
    title: 'Statistiche',
    description:
      'Conteggio delle pagine senza cookie, salvato su questo server. Non viene raccolto alcun dato personale.',
    /** `{title}` is `disabledTitle`, shown bold; `{where}` is `disabledWhere`, in italics. */
    disabled:
      '{title} Non vengono registrate nuove visualizzazioni. Puoi riattivare il conteggio in qualsiasi momento in {where}.',
    disabledTitle: 'Il conteggio delle statistiche è disattivato.',
    disabledWhere: 'Impostazioni → Generale',
    totalViews: 'Visualizzazioni totali',
    lifetime: 'Totale complessivo',
    activeDays: 'Giorni con visite',
    daysRecorded: 'Giorni registrati',
    devices: 'Desktop e mobile',
    deviceSplit: 'Ripartizione per dispositivo',
    noVisitsYet: 'Ancora nessuna visita',
    dailyTrend: 'Andamento giornaliero (ultimi 14 giorni)',
    /** Tooltip on one bar of the chart. */
    dayViews: (date: string, n: number) =>
      `${date}: ${n} ${n === 1 ? 'visualizzazione' : 'visualizzazioni'}`,
    noViews:
      'Ancora nessuna visualizzazione registrata. Visita le pagine del portfolio per avviare il conteggio.',
    topPages: 'Pagine più visitate',
    noPages: 'Ancora nessuna pagina registrata.',
    pageViews: (n: number) => `${n} ${n === 1 ? 'visualizzazione' : 'visualizzazioni'}`,
  },
};
