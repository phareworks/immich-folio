/**
 * The sidebar's "Visitors" group: the contact form inbox, client proofing
 * links and the view counts.
 */
export const visitors = {
  /** The page header's kicker above each of the three screens. */
  kicker: 'Visitors',
  refresh: 'Refresh',

  messages: {
    title: 'Messages',
    unread: (n: number) => `${n} unread`,
    description: (days: number) =>
      `Sent through the contact form at /contact. Stored on this server and deleted after ${days} days.`,
    /** `{link}` is a link labelled with `formOffLink`. */
    formOff: 'The contact form is switched off, so no new messages arrive. {link}.',
    formOffLink: 'Turn it on in Settings → Legal',
    noNotify: 'No notification is set up, so new messages only show up here. {link}.',
    noNotifyLink: 'Add an ntfy URL in Settings → Legal',
    empty: 'No messages.',
    /** Read out after the sender's name by screen readers. */
    unreadMarker: ' (unread)',
    reply: 'Reply by email',
    markUnread: 'Mark unread',
    delete: 'Delete',
    deleteTitle: (name: string) => `Delete the message from ${name}?`,
    deleteMessage: 'It is removed from this server and cannot be restored.',
    deleteFailed: (status: number) => `Delete failed (HTTP ${status}).`,
    filterLabel: 'Filter messages',
    filterAll: (n: number) => `All (${n})`,
    filterUnread: (n: number) => `Unread (${n})`,
    markAllRead: 'Mark all read',
    markAllReadFailed: (status: number) => `Could not mark all read (HTTP ${status}).`,
    noUnread: 'No unread messages.',
    copyEmail: 'Copy email',
    emailCopied: 'Email copied',
    copyEmailPrompt: 'Copy email address:',
    /** The reply mail's subject line, prefilled in the owner's mail client. */
    replySubject: 'Re: your message',
    /** Introduces the quoted original in the reply mail. */
    replyQuote: (name: string) => `${name} wrote:`,
  },

  proofing: {
    title: 'Client proofing',
    description:
      'A private link per client. Picks are saved as they go; you see them here once they submit.',
    /** `{env}` is the PROOFING_WEBHOOK_URL variable name. */
    webhookTip:
      'Tip: set {env} to be notified (Discord, Slack, Gotify, n8n, …) when a client submits.',
    empty: 'No client links yet.',
    states: {
      open: 'Open',
      submitted: 'Submitted',
      expired: 'Expired',
    },
    downloads: {
      none: 'No downloads',
      selection: 'Selection as ZIP',
      album: 'Whole album as ZIP',
    },
    clusteringModes: {
      auto: 'Default (All photos first, Stages tab available)',
      always: 'Always show trip stages',
      off: 'Off (flat grid)',
    },
    create: {
      title: 'New client link',
      client: 'Client',
      clientPlaceholder: 'Anna & Ben',
      album: 'Album',
      chooseAlbum: 'Choose an Immich album…',
      loadingAlbums: 'Loading albums…',
      validUntil: 'Valid until (optional)',
      downloads: 'Downloads',
      limit: 'Download limit (optional)',
      unlimited: 'Unlimited',
      reviewers: 'Reviewers (optional, comma-separated)',
      reviewersPlaceholder: 'Anna, Ben',
      presetLabel: 'Session mode',
      presetSelection: 'Photobook / selection',
      presetSelectionDesc:
        'Pick favorites from an existing album — with optional multi-reviewer votes, consensus filters, retouch flags, notes, and Lightroom/JSON export.',
      presetEvent: 'Event / guest uploads',
      presetEventDesc:
        'One shared Immich album where guests upload photos and videos with their name, browse by place or contributor, and download originals — no voting or selection lock.',
      allowOpenGuests: 'Allow guests to enter their own name (no fixed list needed)',
      allowSubmit: 'Allow guests to submit and lock the selection',
      collectShareLabel: 'Shared upload album link',
      collectDetectedLabel: 'Detected Immich upload albums',
      collectShareHint:
        'Paste one Immich Shared Link with “Allow upload” enabled. Guests upload straight into this album — no separate selection album needed.',
      collectChangeAlbum: 'Change',
      collectTitleLabel: 'Event title',
      collectTitlePlaceholder: 'e.g. New Year Trip 2026',
      collectGuestUploadsDisabled:
        'Guest uploads are turned off in Settings → General. Enable them there to create a shared upload link.',
      pin: 'Access PIN / password (optional)',
      pinPlaceholder: 'Min. 4 characters…',
      clustering: 'Trip clustering',
      creating: 'Creating…',
      submit: 'Create link',
    },
    card: {
      albumMissing: 'Album not found in Immich',
      /** `of` is null when the album's size is unknown. */
      selected: (n: number, of: number | null) =>
        of === null ? `${n} selected` : `${n} of ${of} selected`,
      created: (date: string) => `created ${date}`,
      validUntil: (date: string) => `valid until ${date}`,
      /** `limit` is null when downloads are unlimited. */
      downloadsUsed: (used: number, limit: number | null) =>
        limit === null ? `${used} used` : `${used} / ${limit} used`,
      submitted: (date: string) => `submitted ${date}`,
      copied: 'Copied',
      copyLink: 'Copy link',
      copyInvite: 'Copy invite',
      openGuestsBadge: 'Open guests',
      noSubmitBadge: 'Open gathering',
      collectModeBadge: 'Collection',
      manage: 'Manage',
      collectPhotoCount: (n: number | null) =>
        n === null ? 'Photos' : `${n} ${n === 1 ? 'photo' : 'photos'}`,
      inviteSelectionText: (url: string) =>
        `You can pick your favourite photos together here:\n${url}\n\nChoose your name and tap the book icon on the photos you want — everything saves automatically.`,
      inviteEventText: (url: string, uploadUrl: string) =>
        `View and share your event photos here:\n${url}\n\nUpload your own photos directly:\n${uploadUrl}`,
      /** Label of the browser prompt shown when the clipboard is unavailable. */
      copyPrompt: 'Copy:',
      open: 'Open',
      selection: 'Selection',
      lightroomTitle:
        "File names without extension, comma-separated — paste into Lightroom's or Capture One's filename filter to find the RAW files too",
      copyLightroom: 'Copy file names (Lightroom)',
      reopen: 'Reopen for changes',
      resetDownloads: 'Reset downloads',
      deleteLink: 'Delete link',
      deleteConfirm: (client: string) => `Delete the link for ${client}? It stops working at once.`,
      noPicks: 'No photos selected yet.',
      editSettings: 'Edit settings',
      saveSettings: 'Save settings',
      savingSettings: 'Saving…',
      cancelEdit: 'Cancel',
      agreedSummary: (n: number) => `${n} ${n === 1 ? 'agreed' : 'agreed'}`,
      needsEditSummary: (n: number) => `${n} ${n === 1 ? 'needs edit' : 'need edit'}`,
      commentsSummary: (n: number) => `${n} ${n === 1 ? 'note' : 'notes'}`,
      exportPhotobookJson: 'Photobook JSON',
      copyNeedsEditLightroom: 'Copy Needs Editing (Lightroom)',
      exportNeedsEditJson: 'Needs Editing JSON',
      pinSetPlaceholder: 'Leave blank to keep existing PIN',
      clearPin: 'Remove PIN',
      filterLabel: 'Filter picks',
      filterAll: 'All',
      filterSelected: 'Selected',
      filterAgreed: 'Both agreed',
      filterNeedsEdit: 'Needs editing',
      filterCommented: 'With notes',
      filterEmpty: 'No photos match this filter.',
      noteBadge: 'note(s)',
      contributorsTitle: 'Extra & guest upload albums (optional)',
      contributorsHint:
        'Merge extra Immich albums or paste an Immich Shared Link with “Allow upload” so guests can upload into their own inbox album without changing the main album.',
      contributorSharePlaceholder: 'Immich shared link URL or key…',
      contributorLabelPlaceholder: 'Label (e.g. Julia)',
      contributorVerifyAdd: 'Verify & add',
      contributorVerifying: 'Checking…',
      contributorExtraAlbumSelect: 'Or merge an existing Immich album…',
      contributorUploadBadge: 'Guest upload',
      contributorReadOnlyBadge: 'Merged',
      contributorRemove: 'Remove',
      contributorSameAlbumError:
        'Guest uploads must target a separate Immich album, not the main album.',
      contributorsSummary: (n: number) => `${n} extra ${n === 1 ? 'album' : 'albums'}`,
      contributorsReadOnlyTitle: 'Additional linked albums (optional)',
      contributorsReadOnlyHint:
        'Merge photos from extra Immich albums into this proofing session (read-only). To allow guest uploads, enable “Guest uploads” in Settings → General.',
    },
  },

  analytics: {
    title: 'Analytics',
    description: 'Cookieless page counts, kept on this server. No personal data is collected.',
    /** `{title}` is `disabledTitle`, shown bold; `{where}` is `disabledWhere`, in italics. */
    disabled:
      '{title} No new visitor views are being recorded. You can re-enable tracking anytime under {where}.',
    disabledTitle: 'Analytics Tracking is Currently Disabled.',
    disabledWhere: 'Settings → General',
    totalViews: 'Total Page Views',
    lifetime: 'Lifetime aggregate',
    activeDays: 'Active Days Tracked',
    daysRecorded: 'Days recorded',
    devices: 'Desktop vs Mobile',
    deviceSplit: 'Device distribution',
    noVisitsYet: 'No visits yet',
    dailyTrend: 'Daily Traffic Trend (Last 14 Days)',
    /** Tooltip on one bar of the chart. */
    dayViews: (date: string, n: number) => `${date}: ${n} views`,
    noViews: 'No pageviews recorded yet. Visit portfolio pages to start tracking!',
    topPages: 'Top Visited Pages',
    noPages: 'No pages recorded yet.',
    pageViews: (n: number) => `${n} views`,
  },
};
