import type { AdminDictionary } from '../index';

/**
 * The sidebar's "Visitors" group: the contact form inbox, client proofing
 * links and the view counts.
 */
export const visitors: AdminDictionary['visitors'] = {
  /** The page header's kicker above each of the three screens. */
  kicker: 'Visitantes',
  refresh: 'Actualizar',

  messages: {
    title: 'Mensajes',
    unread: (n: number) => `${n} sin leer`,
    description: (days: number) =>
      `Enviados desde el formulario de contacto de /contact. Se guardan en este servidor y se eliminan pasados ${days} ${days === 1 ? 'día' : 'días'}.`,
    /** `{link}` is a link labelled with `formOffLink`. */
    formOff:
      'El formulario de contacto está desactivado, así que no llegan mensajes nuevos. {link}.',
    formOffLink: 'Actívalo en Ajustes → Información legal',
    noNotify:
      'No hay ninguna notificación configurada, así que los mensajes nuevos solo aparecen aquí. {link}.',
    noNotifyLink: 'Añade una URL de ntfy en Ajustes → Información legal',
    empty: 'No hay mensajes.',
    /** Read out after the sender's name by screen readers. */
    unreadMarker: ' (sin leer)',
    reply: 'Responder por correo',
    markUnread: 'Marcar como no leído',
    delete: 'Eliminar',
    deleteTitle: (name: string) => `¿Eliminar el mensaje de ${name}?`,
    deleteMessage: 'Se borra de este servidor y no se puede restaurar.',
    deleteFailed: (status: number) => `No se ha podido eliminar (HTTP ${status}).`,
    filterLabel: 'Filtrar mensajes',
    filterAll: (n: number) => `Todos (${n})`,
    filterUnread: (n: number) => `Sin leer (${n})`,
    markAllRead: 'Marcar todo como leído',
    markAllReadFailed: (status: number) => `No se pudo marcar todo como leído (HTTP ${status}).`,
    noUnread: 'No hay mensajes sin leer.',
    copyEmail: 'Copiar correo',
    emailCopied: 'Correo copiado',
    copyEmailPrompt: 'Copiar dirección de correo:',
    /** The reply mail's subject line, prefilled in the owner's mail client. */
    replySubject: 'Re: tu mensaje',
    /** Introduces the quoted original in the reply mail. */
    replyQuote: (name: string) => `${name} escribió:`,
  },

  proofing: {
    title: 'Selección por clientes',
    description:
      'Un enlace privado por cliente. Las fotos elegidas se guardan sobre la marcha; las verás aquí en cuanto el cliente envíe su selección.',
    /** `{env}` is the PROOFING_WEBHOOK_URL variable name. */
    webhookTip:
      'Consejo: define {env} para recibir un aviso (Discord, Slack, Gotify, n8n…) cuando un cliente envíe su selección.',
    empty: 'Todavía no hay enlaces de clientes.',
    states: {
      open: 'Abierto',
      submitted: 'Enviado',
      expired: 'Caducado',
    },
    downloads: {
      none: 'Sin descargas',
      selection: 'Selección como ZIP',
      album: 'Álbum completo como ZIP',
    },
    clusteringModes: {
      auto: 'Predeterminado (Todas las fotos primero, pestaña Etapas disponible)',
      always: 'Mostrar siempre etapas del viaje',
      off: 'Desactivado (cuadrícula plana)',
    },
    create: {
      title: 'Nuevo enlace de cliente',
      client: 'Cliente',
      clientPlaceholder: 'Ana y Pablo',
      album: 'Álbum',
      chooseAlbum: 'Elige un álbum de Immich…',
      loadingAlbums: 'Cargando álbumes…',
      validUntil: 'Válido hasta (opcional)',
      downloads: 'Descargas',
      limit: 'Límite de descargas (opcional)',
      unlimited: 'Ilimitadas',
      reviewers: 'Revisores (opcional, separados por comas)',
      reviewersPlaceholder: 'Ana, Pablo',
      presetLabel: 'Modo de sesión',
      presetSelection: 'Álbum / selección',
      presetSelectionDesc:
        'Elige favoritas de un álbum existente — con votos de varios revisores, filtros de consenso, marcas de retoque, notas y exportación para Lightroom/JSON.',
      presetEvent: 'Evento / fotos de invitados',
      presetEventDesc:
        'Un único álbum compartido de Immich donde los invitados suben fotos y vídeos con su nombre, exploran por lugar o autor y descargan originales — sin votación ni bloqueo.',
      allowOpenGuests: 'Permitir que los invitados escriban su nombre (sin lista fija)',
      allowSubmit: 'Permitir que los invitados envíen y bloqueen la selección',
      collectShareLabel: 'Enlace del álbum compartido de subida',
      collectDetectedLabel: 'Álbumes de subida de Immich detectados',
      collectShareHint:
        'Pega un enlace compartido de Immich con “Permitir subida”. Los invitados suben directamente a este álbum, sin necesidad de uno separado.',
      collectChangeAlbum: 'Cambiar',
      collectTitleLabel: 'Título del evento',
      collectTitlePlaceholder: 'p. ej. Viaje de Año Nuevo 2026',
      collectGuestUploadsDisabled:
        'Las subidas de invitados están desactivadas en Ajustes → General. Actívalas allí para crear un álbum compartido.',
      pin: 'PIN / contraseña de acceso (opcional)',
      pinPlaceholder: 'Mín. 4 caracteres…',
      clustering: 'Agrupación por viaje',
      creating: 'Creando…',
      submit: 'Crear enlace',
    },
    card: {
      albumMissing: 'No se encuentra el álbum en Immich',
      /** `of` is null when the album's size is unknown. */
      selected: (n: number, of: number | null) => {
        const word = n === 1 ? 'seleccionada' : 'seleccionadas';
        return of === null ? `${n} ${word}` : `${n} de ${of} ${word}`;
      },
      created: (date: string) => `creado el ${date}`,
      validUntil: (date: string) => `válido hasta el ${date}`,
      /** `limit` is null when downloads are unlimited. */
      downloadsUsed: (used: number, limit: number | null) =>
        limit === null
          ? `${used} ${used === 1 ? 'descarga usada' : 'descargas usadas'}`
          : `${used} / ${limit} descargas usadas`,
      submitted: (date: string) => `enviado el ${date}`,
      copied: 'Copiado',
      copyLink: 'Copiar enlace',
      copyInvite: 'Copiar invitación',
      openGuestsBadge: 'Invitados libres',
      noSubmitBadge: 'Recopilación abierta',
      inviteSelectionText: (url: string) =>
        `Elegid vuestras fotos favoritas juntos aquí:\n${url}\n\nElegid vuestro nombre y pulsad el icono del libro — todo se guarda automáticamente.`,
      inviteEventText: (url: string, uploadUrl: string) =>
        `Ved y compartid las fotos del evento aquí:\n${url}\n\nSubid vuestras propias fotos directamente:\n${uploadUrl}`,
      /** Label of the browser prompt shown when the clipboard is unavailable. */
      copyPrompt: 'Copia:',
      collectModeBadge: 'Colección',
      manage: 'Gestionar',
      collectPhotoCount: (n: number | null) =>
        n === null ? 'Fotos' : `${n} ${n === 1 ? 'foto' : 'fotos'}`,
      open: 'Abrir',
      selection: 'Selección',
      lightroomTitle:
        'Nombres de archivo sin extensión, separados por comas: pégalos en el filtro de nombre de archivo de Lightroom o Capture One para encontrar también los archivos RAW',
      copyLightroom: 'Copiar nombres de archivo (Lightroom)',
      reopen: 'Reabrir para cambios',
      resetDownloads: 'Restablecer descargas',
      deleteLink: 'Eliminar enlace',
      deleteConfirm: (client: string) =>
        `¿Eliminar el enlace de ${client}? Dejará de funcionar de inmediato.`,
      noPicks: 'Todavía no hay fotos seleccionadas.',
      editSettings: 'Editar ajustes',
      saveSettings: 'Guardar ajustes',
      savingSettings: 'Guardando…',
      cancelEdit: 'Cancelar',
      agreedSummary: (n: number) => `${n} ${n === 1 ? 'en común' : 'en común'}`,
      needsEditSummary: (n: number) => `${n} para editar`,
      commentsSummary: (n: number) => `${n} ${n === 1 ? 'nota' : 'notas'}`,
      exportPhotobookJson: 'Fotolibro JSON',
      copyNeedsEditLightroom: 'Copiar «Para editar» (Lightroom)',
      exportNeedsEditJson: 'Para editar JSON',
      pinSetPlaceholder: 'Dejar vacío para mantener el PIN',
      clearPin: 'Quitar PIN',
      filterLabel: 'Filtrar selección',
      filterAll: 'Todas',
      filterSelected: 'Seleccionadas',
      filterAgreed: 'Ambos de acuerdo',
      filterNeedsEdit: 'Para editar',
      filterCommented: 'Con notas',
      filterEmpty: 'Ninguna foto coincide con este filtro.',
      noteBadge: 'nota(s)',
      contributorsTitle: 'Álbumes extra y de subida para invitados (opcional)',
      contributorsHint:
        'Combina álbumes extra de Immich o pega un enlace compartido de Immich con «Permitir subida» para que los invitados añadan fotos sin tocar el álbum principal.',
      contributorSharePlaceholder: 'URL o clave del enlace compartido de Immich…',
      contributorLabelPlaceholder: 'Etiqueta (ej. Julia)',
      contributorVerifyAdd: 'Verificar y añadir',
      contributorVerifying: 'Comprobando…',
      contributorExtraAlbumSelect: 'O combinar otro álbum de Immich…',
      contributorUploadBadge: 'Subida de invitados',
      contributorReadOnlyBadge: 'Combinado',
      contributorRemove: 'Quitar',
      contributorSameAlbumError:
        'La subida de invitados debe apuntar a un álbum separado de Immich, no al principal.',
      contributorsSummary: (n: number) => `${n} ${n === 1 ? 'álbum extra' : 'álbumes extra'}`,
      contributorsReadOnlyTitle: 'Álbumes adicionales vinculados (opcional)',
      contributorsReadOnlyHint:
        'Combina fotos de otros álbumes de Immich en esta sesión (solo lectura). Para permitir subidas de invitados, activa «Subidas de invitados» en Ajustes → General.',
    },
  },

  analytics: {
    title: 'Estadísticas',
    description:
      'Recuento de visitas sin cookies, guardado en este servidor. No se recoge ningún dato personal.',
    /** `{title}` is `disabledTitle`, shown bold; `{where}` is `disabledWhere`, in italics. */
    disabled:
      '{title} No se están registrando visitas nuevas. Puedes volver a activar el recuento cuando quieras en {where}.',
    disabledTitle: 'El recuento de visitas está desactivado.',
    disabledWhere: 'Ajustes → General',
    totalViews: 'Visitas totales',
    lifetime: 'Total desde el inicio',
    activeDays: 'Días con registro',
    daysRecorded: 'Días registrados',
    devices: 'Ordenador frente a móvil',
    deviceSplit: 'Reparto por dispositivo',
    noVisitsYet: 'Aún no hay visitas',
    dailyTrend: 'Tráfico diario (últimos 14 días)',
    /** Tooltip on one bar of the chart. */
    dayViews: (date: string, n: number) => `${date}: ${n} ${n === 1 ? 'visita' : 'visitas'}`,
    noViews:
      'Todavía no se ha registrado ninguna visita. ¡Visita las páginas del portfolio para empezar el recuento!',
    topPages: 'Páginas más visitadas',
    noPages: 'Todavía no se ha registrado ninguna página.',
    pageViews: (n: number) => `${n} ${n === 1 ? 'visita' : 'visitas'}`,
  },
};
