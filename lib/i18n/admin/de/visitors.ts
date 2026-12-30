import type { AdminDictionary } from '../index';

/**
 * The sidebar's "Visitors" group: the contact form inbox, client proofing
 * links and the view counts.
 */
export const visitors: AdminDictionary['visitors'] = {
  /** The page header's kicker above each of the three screens. */
  kicker: 'Besucher',
  refresh: 'Aktualisieren',

  messages: {
    title: 'Nachrichten',
    unread: (n: number) => `${n} ungelesen`,
    description: (days: number) =>
      `Über das Kontaktformular unter /contact gesendet. Auf diesem Server gespeichert und nach ${days} ${days === 1 ? 'Tag' : 'Tagen'} gelöscht.`,
    /** `{link}` is a link labelled with `formOffLink`. */
    formOff: 'Das Kontaktformular ist ausgeschaltet, es kommen keine neuen Nachrichten an. {link}.',
    formOffLink: 'Unter Einstellungen → Rechtliches einschalten',
    noNotify: 'Keine Benachrichtigung eingerichtet, neue Nachrichten erscheinen nur hier. {link}.',
    noNotifyLink: 'Unter Einstellungen → Rechtliches eine ntfy-URL hinterlegen',
    empty: 'Keine Nachrichten.',
    /** Read out after the sender's name by screen readers. */
    unreadMarker: ' (ungelesen)',
    reply: 'Per E-Mail antworten',
    markUnread: 'Als ungelesen markieren',
    delete: 'Löschen',
    deleteTitle: (name: string) => `Die Nachricht von ${name} löschen?`,
    deleteMessage: 'Sie wird von diesem Server entfernt und lässt sich nicht wiederherstellen.',
    deleteFailed: (status: number) => `Löschen fehlgeschlagen (HTTP ${status}).`,
    filterLabel: 'Nachrichten filtern',
    filterAll: (n: number) => `Alle (${n})`,
    filterUnread: (n: number) => `Ungelesen (${n})`,
    markAllRead: 'Alle als gelesen markieren',
    markAllReadFailed: (status: number) =>
      `Alle als gelesen markieren fehlgeschlagen (HTTP ${status}).`,
    noUnread: 'Keine ungelesenen Nachrichten.',
    copyEmail: 'E-Mail kopieren',
    emailCopied: 'E-Mail kopiert',
    copyEmailPrompt: 'E-Mail-Adresse kopieren:',
    /** The reply mail's subject line, prefilled in the owner's mail client. */
    replySubject: 'Re: deine Nachricht',
    /** Introduces the quoted original in the reply mail. */
    replyQuote: (name: string) => `${name} schrieb:`,
  },

  proofing: {
    title: 'Kundenauswahl',
    description:
      'Ein privater Link pro Kunde. Die Auswahl wird laufend gespeichert; hier siehst du sie, sobald sie abgeschickt wurde.',
    /** `{env}` is the PROOFING_WEBHOOK_URL variable name. */
    webhookTip:
      'Tipp: Setze {env}, um benachrichtigt zu werden (Discord, Slack, Gotify, n8n, …), wenn ein Kunde seine Auswahl abschickt.',
    empty: 'Noch keine Kundenlinks.',
    states: {
      open: 'Offen',
      submitted: 'Abgeschickt',
      expired: 'Abgelaufen',
    },
    downloads: {
      none: 'Keine Downloads',
      selection: 'Auswahl als ZIP',
      album: 'Ganzes Album als ZIP',
    },
    clusteringModes: {
      auto: 'Standard (Alle Fotos zuerst, Tab „Etappen“ verfügbar)',
      always: 'Immer Reise-Etappen anzeigen',
      off: 'Aus (einfaches Raster)',
    },
    create: {
      title: 'Neuer Kundenlink',
      client: 'Kunde',
      clientPlaceholder: 'Anna & Ben',
      album: 'Album',
      chooseAlbum: 'Immich-Album wählen…',
      loadingAlbums: 'Alben werden geladen…',
      validUntil: 'Gültig bis (optional)',
      downloads: 'Downloads',
      limit: 'Download-Limit (optional)',
      unlimited: 'Unbegrenzt',
      reviewers: 'Reviewer (optional, kommagetrennt)',
      reviewersPlaceholder: 'Lena, Jonas',
      presetLabel: 'Modus',
      presetSelection: 'Fotobuch / Auswahl',
      presetSelectionDesc:
        'Favoriten aus einem bestehenden Album wählen — optional mit mehreren Reviewern, Konsens-Filtern, Bearbeiten-Flags, Notizen sowie Lightroom-/JSON-Export.',
      presetEvent: 'Event / Gäste-Uploads',
      presetEventDesc:
        'Ein gemeinsames Immich-Album, in das Gäste Fotos & Videos mit ihrem Namen hochladen, nach Ort oder Person stöbern und Originale laden — ohne Abstimmung oder Sperre.',
      allowOpenGuests: 'Gäste dürfen eigenen Namen eingeben (ohne feste Liste)',
      allowSubmit: 'Gäste dürfen die Auswahl absenden und sperren',
      collectShareLabel: 'Geteilter Upload-Album-Link',
      collectDetectedLabel: 'Erkannte Immich-Upload-Alben',
      collectShareHint:
        'Einen Immich-Shared-Link mit „Allow upload“ einfügen. Gäste laden direkt in dieses Album hoch — kein zweites Auswahl-Album nötig.',
      collectChangeAlbum: 'Ändern',
      collectTitleLabel: 'Event-Titel',
      collectTitlePlaceholder: 'z. B. Silvester-Urlaub 2026',
      collectGuestUploadsDisabled:
        'Gast-Uploads sind in Einstellungen → Allgemein deaktiviert. Bitte dort aktivieren, um ein Sammelalbum anzulegen.',
      pin: 'Zugangs-PIN / Passwort (optional)',
      pinPlaceholder: 'Mind. 4 Zeichen…',
      clustering: 'Reise-Clustering',
      creating: 'Wird erstellt…',
      submit: 'Link erstellen',
    },
    card: {
      albumMissing: 'Album in Immich nicht gefunden',
      /** `of` is null when the album's size is unknown. */
      selected: (n: number, of: number | null) =>
        of === null ? `${n} ausgewählt` : `${n} von ${of} ausgewählt`,
      created: (date: string) => `erstellt am ${date}`,
      validUntil: (date: string) => `gültig bis ${date}`,
      /** `limit` is null when downloads are unlimited. */
      downloadsUsed: (used: number, limit: number | null) =>
        limit === null ? `${used} genutzt` : `${used} / ${limit} genutzt`,
      submitted: (date: string) => `abgeschickt am ${date}`,
      copied: 'Kopiert',
      copyLink: 'Link kopieren',
      copyInvite: 'Einladung kopieren',
      openGuestsBadge: 'Offene Gäste',
      noSubmitBadge: 'Offene Sammlung',
      inviteSelectionText: (url: string) =>
        `Hier könnt ihr gemeinsam eure Lieblingsfotos aussuchen:\n${url}\n\nWählt euren Namen und tippt aufs Buch-Symbol — alles wird automatisch gespeichert.`,
      inviteEventText: (url: string, uploadUrl: string) =>
        `Hier findet ihr alle Fotos vom Event:\n${url}\n\nEigene Fotos direkt hochladen:\n${uploadUrl}`,
      /** Label of the browser prompt shown when the clipboard is unavailable. */
      copyPrompt: 'Kopieren:',
      collectModeBadge: 'Sammelalbum',
      manage: 'Verwalten',
      collectPhotoCount: (n: number | null) =>
        n === null ? 'Fotos' : `${n} ${n === 1 ? 'Foto' : 'Fotos'}`,
      open: 'Öffnen',
      selection: 'Auswahl',
      lightroomTitle:
        'Dateinamen ohne Endung, kommagetrennt — in den Dateinamenfilter von Lightroom oder Capture One einfügen, um auch die RAW-Dateien zu finden',
      copyLightroom: 'Dateinamen kopieren (Lightroom)',
      reopen: 'Für Änderungen wieder öffnen',
      resetDownloads: 'Downloads zurücksetzen',
      deleteLink: 'Link löschen',
      deleteConfirm: (client: string) =>
        `Den Link für ${client} löschen? Er funktioniert danach sofort nicht mehr.`,
      noPicks: 'Noch keine Fotos ausgewählt.',
      editSettings: 'Einstellungen bearbeiten',
      saveSettings: 'Einstellungen speichern',
      savingSettings: 'Wird gespeichert…',
      cancelEdit: 'Abbrechen',
      agreedSummary: (n: number) => `${n} ${n === 1 ? 'Einigung' : 'Einigungen'}`,
      needsEditSummary: (n: number) => `${n} bearbeiten`,
      commentsSummary: (n: number) => `${n} ${n === 1 ? 'Notiz' : 'Notizen'}`,
      exportPhotobookJson: 'Fotobuch JSON',
      copyNeedsEditLightroom: '„Bearbeiten“ kopieren (Lightroom)',
      exportNeedsEditJson: 'Bearbeiten JSON',
      pinSetPlaceholder: 'Leer lassen, um PIN zu behalten',
      clearPin: 'PIN entfernen',
      filterLabel: 'Auswahl filtern',
      filterAll: 'Alle',
      filterSelected: 'Ausgewählt',
      filterAgreed: 'Beide einig',
      filterNeedsEdit: 'Bearbeiten',
      filterCommented: 'Mit Notiz',
      filterEmpty: 'Keine Fotos entsprechen diesem Filter.',
      noteBadge: 'Notiz(en)',
      contributorsTitle: 'Zusatz- & Gäste-Upload-Alben (optional)',
      contributorsHint:
        'Füge weitere Immich-Alben hinzu oder hinterlege einen Immich-Shared-Link mit „Upload erlauben“, damit Gäste eigene Fotos in ein separates Sammel-Album hochladen können.',
      contributorSharePlaceholder: 'Immich-Shared-Link-URL oder Key…',
      contributorLabelPlaceholder: 'Name / Label (z. B. Julia)',
      contributorVerifyAdd: 'Link prüfen & hinzufügen',
      contributorVerifying: 'Wird geprüft…',
      contributorExtraAlbumSelect: 'Oder weiteres Immich-Album zusammenführen…',
      contributorUploadBadge: 'Gäste-Upload',
      contributorReadOnlyBadge: 'Verknüpft',
      contributorRemove: 'Entfernen',
      contributorSameAlbumError:
        'Das Ziel-Album für Gäste-Uploads muss ein separates Immich-Album sein, nicht das Hauptalbum.',
      contributorsSummary: (n: number) => `${n} Zusatz-${n === 1 ? 'Album' : 'Alben'}`,
      contributorsReadOnlyTitle: 'Zusatz-Alben zusammenführen (optional)',
      contributorsReadOnlyHint:
        'Fügt Fotos weiterer Immich-Alben schreibgeschützt in diese Kundenauswahl ein. Für Gäste-Uploads bitte „Gäste-Uploads“ unter Einstellungen → Allgemein aktivieren.',
    },
  },

  analytics: {
    title: 'Statistik',
    description:
      'Seitenaufrufe ohne Cookies gezählt und auf diesem Server gespeichert. Es werden keine personenbezogenen Daten erfasst.',
    /** `{title}` is `disabledTitle`, shown bold; `{where}` is `disabledWhere`, in italics. */
    disabled:
      '{title} Neue Besucheraufrufe werden nicht erfasst. Du kannst die Zählung jederzeit unter {where} wieder einschalten.',
    disabledTitle: 'Die Statistik ist derzeit ausgeschaltet.',
    disabledWhere: 'Einstellungen → Allgemein',
    totalViews: 'Seitenaufrufe gesamt',
    lifetime: 'Seit Beginn der Zählung',
    activeDays: 'Erfasste Tage',
    daysRecorded: 'Tage mit Aufrufen',
    devices: 'Desktop vs. Mobil',
    deviceSplit: 'Verteilung nach Gerät',
    noVisitsYet: 'Noch keine Aufrufe',
    dailyTrend: 'Aufrufe pro Tag (letzte 14 Tage)',
    /** Tooltip on one bar of the chart. */
    dayViews: (date: string, n: number) => `${date}: ${n} ${n === 1 ? 'Aufruf' : 'Aufrufe'}`,
    noViews:
      'Noch keine Seitenaufrufe erfasst. Besuche Seiten deines Portfolios, um die Zählung zu starten!',
    topPages: 'Meistbesuchte Seiten',
    noPages: 'Noch keine Seiten erfasst.',
    pageViews: (n: number) => `${n} ${n === 1 ? 'Aufruf' : 'Aufrufe'}`,
  },
};
