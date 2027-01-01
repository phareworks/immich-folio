import type { AdminDictionary } from '../index';

/**
 * The diagnostics page (`app/admin/components/DiagnosticsView.tsx`). The doctor's
 * findings themselves are in `doctor.ts`; the alt-text finding is built here,
 * on the page, and lives under `altText`.
 */
export const diagnostics: AdminDictionary['diagnostics'] = {
  /** Groups the checks are filed under. */
  groups: {
    connection: 'Conexión',
    security: 'Seguridad',
    content: 'Contenido',
  },

  /** A finding's level — shown to screen readers and in the copied report. */
  levels: {
    ok: 'Correcto',
    warn: 'Revisar',
    error: 'Problema',
  },

  /** Buttons that lead to the fix for a finding. ↗ marks one that opens the docs. */
  fixes: {
    howToSetIt: 'Cómo configurarlo',
    cdnSetup: 'Configuración de la CDN',
    openSettings: 'Abrir ajustes',
    openPages: 'Abrir páginas',
    openInPages: 'Abrir en Páginas',
    howToFix: 'Cómo solucionarlo',
    howToSetUp: 'Cómo ponerlo en marcha',
    apiKeyPermissions: 'Permisos de la clave de API',
  },

  altText: {
    captionsOffTitle: 'Las descripciones de las fotos no se usan como texto alternativo',
    captionsOffDetail:
      '«Descripción de la foto» está desactivada en Ajustes → General, así que todas las fotos del sitio tienen el texto alternativo vacío, tenga Immich lo que tenga.',
    /** Appended to the details below, so it starts with a space. */
    unreadable: (n: number) =>
      n === 1
        ? ` ${n} álbum no se ha podido leer y no se cuenta.`
        : ` ${n} álbumes no se han podido leer y no se cuentan.`,
    allTitle: (total: number) => `Las ${total} fotos publicadas tienen texto alternativo`,
    /** `unreadable` is the sentence above, or ''. */
    allDetail: (unreadable: string) => `Cada foto lleva su descripción de Immich.${unreadable}`,
    missingTitle: (n: number) =>
      n === 1
        ? `${n} foto publicada no tiene texto alternativo`
        : `${n} fotos publicadas no tienen texto alternativo`,
    missingDetail: (unreadable: string) =>
      `Folio usa la descripción de Immich como texto alternativo. Sin ella, los lectores de pantalla no anuncian nada y los buscadores no indexan nada de la foto.${unreadable}`,
    pendingTitle: 'Comprobando el texto alternativo…',
    pendingDetail: 'Leyendo todos los álbumes publicados; las bibliotecas grandes tardan un poco.',
    failedTitle: 'No se ha podido comprobar el texto alternativo',
    failedDetail:
      'Los álbumes no se han cargado. Si Immich está desconectado, ese es el motivo: inténtalo de nuevo cuando vuelva.',
    coverage: (described: number, total: number, percent: number) =>
      `${described} de ${total} con descripción · ${percent} %`,
    albumMissing: (missing: number, total: number) => `${missing} de ${total} sin descripción`,
    openInImmich: (fileName: string) => `${fileName} — abrir en Immich`,
    more: (n: number) => `+${n} más`,
    showPhotos: 'Mostrar fotos',
    hidePhotos: 'Ocultar fotos',
    noteAdd: 'Añade la descripción en Immich y pulsa Recargar en la barra superior.',
    /** `{url}` is Immich's address, shown as code. */
    noteExternal: 'Las fotos se abren en {url}, el dominio externo de Immich.',
    /** `{setting}` is `externalDomain` below, shown in bold. */
    noteInternal:
      'Las fotos se abren en {url}, la dirección con la que Folio llega a Immich y que quizá tu navegador no pueda abrir. Configura {setting} en Immich (Administration → Settings → Server) y los enlaces usarán esa dirección.',
    /** The name of the setting in Immich's own (English) interface. */
    externalDomain: 'External domain',
  },

  header: {
    kicker: 'Sistema',
    checking: 'Comprobando…',
    allClear: 'Nada requiere tu atención',
    attention: (n: number, total: number) =>
      `${n} de ${total} comprobaciones ${n === 1 ? 'merece' : 'merecen'} un vistazo`,
    /** `date` is already formatted for the browser's locale. */
    lastRun: (date: string) => `Última ejecución: ${date}`,
    running: 'Ejecutando las comprobaciones…',
    runAgain: 'Volver a ejecutar',
    copyTitle: 'Markdown, listo para pegar en una incidencia',
    copy: 'Copiar informe',
    copied: 'Copiado',
  },

  errors: {
    failed: (reason: string) => `El diagnóstico ha fallado. ${reason}`,
    copyFailed: 'No se ha podido copiar: tu navegador ha denegado el acceso al portapapeles.',
  },

  /** The Markdown report copied to the clipboard. */
  report: {
    heading: 'Diagnóstico de Immich Folio',
    version: (version: string) => `Versión ${version}`,
  },

  vitals: {
    aria: 'Resumen',
    immich: 'Immich',
    connected: 'Conectado',
    disconnected: 'Desconectado',
    config: 'Configuración',
    valid: 'Válida',
    invalid: 'No válida',
    notSetUp: 'Sin configurar',
    backups: 'Copias de seguridad',
    latest: (date: string) => `la última, ${date}`,
    noneYet: 'todavía ninguna',
    version: 'Versión',
    available: (version: string) => `${version} disponible`,
    upToDate: 'actualizado',
  },

  needsAttention: 'Requiere atención',

  storage: {
    title: 'Almacenamiento y caché',
    backupsTitle: (n: number) =>
      `${n} ${n === 1 ? 'copia' : 'copias'} de seguridad de la configuración`,
    backupsDetail: 'Se crean antes de cada guardado en el panel, diez por archivo.',
    manageBackups: 'Gestionar copias de seguridad',
    cacheTitle: (n: number) =>
      `La caché en memoria contiene ${n} ${n === 1 ? 'elemento' : 'elementos'}`,
    cacheDetail:
      'Listas de álbumes y metadatos de fotos de Immich. Recargar vacía la caché y vuelve a leer la configuración; las siguientes visitas serán más lentas, nada más.',
    diskCacheOffTitle: 'La caché de imágenes en disco está desactivada',
    diskCacheOffDetail:
      'Configura CACHE_DIR para conservar miniaturas y vistas previas en disco entre reinicios.',
    diskCacheTitle: (entries: number, usedMb: string, maxMb: string) =>
      `${entries} ${entries === 1 ? 'imagen' : 'imágenes'} en caché de disco (${usedMb} / ${maxMb} MB)`,
    diskCacheDetail: (hits: number, misses: number) =>
      hits + misses > 0
        ? `${Math.round((hits / (hits + misses)) * 100)}% de aciertos (${hits} aciertos, ${misses} fallos). Se vacía junto con la caché en memoria al recargar.`
        : 'Miniaturas y vistas previas en caché de disco. Se vacía junto con la caché en memoria al recargar.',
    diskCachePrewarming: (warmed: number, queued: number) =>
      `Precargando en segundo plano (${warmed} cargadas, ${queued} en cola).`,
    diskCachePrewarmed: (warmed: number, skipped: number) =>
      `Última precarga: ${warmed} cargadas, ${skipped} ya en caché.`,
    diskCachePrewarmFailed: (failed: number) => `${failed} error(es) durante la precarga.`,
    clearing: 'Recargando…',
    clearCache: 'Recargar',
    clearCacheSuccess: 'Caché vaciada y configuración recargada.',
    clearCacheFailed: (status: number) => `No se pudo vaciar la caché (HTTP ${status}).`,
    clearCacheNetworkError: 'No se pudo conectar con el servidor para vaciar la caché.',
  },

  uploadLogs: {
    title: 'Subidas de invitados',
    summaryTitle: (succeeded: number, duplicates: number, failed: number) =>
      `Subidas de invitados: ${succeeded} subidas, ${duplicates} duplicadas, ${failed} fallidas`,
    emptyDetail: 'No se han registrado errores de subida desde que arrancó el servidor.',
    recentDetail: (shown: number) =>
      `Mostrando los últimos ${shown} intento(s) fallido(s) en memoria. Los registros completos también se escriben en stdout/stderr del contenedor.`,
    showLog: 'Mostrar errores',
    hideLog: 'Ocultar errores',
    clear: 'Limpiar registro',
    clearing: 'Limpiando…',
    clearSuccess: 'Registro de subidas limpiado.',
    clearFailed: (status: number) => `No se pudo limpiar el registro (HTTP ${status}).`,
    clearNetworkError: 'No se pudo conectar con el servidor para limpiar el registro de subidas.',
    networkError: 'Red',
    reportHeading: 'Errores recientes en subidas de invitados',
  },

  banner: {
    heading: 'Diagnóstico admin: página cargada con 0 fotos',
    leadPath: (path: string) => `La página ${path} está activa en la configuración de la galería`,
    leadAlbums: (count: number) =>
      ` con ${count} ${count === 1 ? 'álbum configurado' : 'álbumes configurados'}`,
    leadEnd: ', pero Immich no devolvió álbumes ni recursos accesibles.',
    checklistTitle: 'Posibles causas y lista de comprobación:',
    causeVisibilityTitle: 'Acceso al álbum en Immich:',
    causeVisibilityDetail:
      'Comprueba que los álbumes configurados sigan existiendo en Immich y sean legibles con la clave API actual.',
    causeCacheTitle: 'Retardo de caché:',
    causeCacheDetail:
      'Si acabas de añadir el álbum o cambiar permisos, usa «Recargar sin caché» abajo.',
    causeUuidTitle: 'UUID del álbum:',
    causeUuidDetail:
      'Comprueba en el editor de páginas que el UUID coincide con el ID del álbum en Immich.',
    reloadFresh: 'Recargar sin caché (?fresh=1)',
    openPages: 'Abrir editor de páginas',
    backToGallery: 'Volver a la galería',
    reasonAlbumNotFound: (albumSlug: string) =>
      `No se encontró el álbum «${albumSlug}» o no devolvió recursos de Immich.`,
    reasonSingleAlbumEmpty: (albumName: string) =>
      `El álbum único «${albumName}» no se encontró o devolvió 0 recursos.`,
    reasonStandaloneNotFound: (slug: string) =>
      `El slug de álbum independiente «${slug}» no se encontró entre los álbumes publicados de Immich.`,
  },
};
