export const doctor = {
  authSecret: {
    missingTitle: 'Не задана переменная AUTH_SECRET',
    missingDetail:
      'Токены и сессии подписываются временным ключом и сбрасываются при перезапуске. Задайте постоянный AUTH_SECRET.',
    shortTitle: (length: number) => `Ключ AUTH_SECRET слишком короткий (${length} симв.)`,
    shortDetail: (min: number) => `Используйте не менее ${min} случайных символов.`,
    okTitle: 'Ключ AUTH_SECRET задан',
    okDetail: (length: number) => `Длина: ${length} симв.`,
  },
  proxyHops: {
    noProxyTitle: 'Обратный прокси не обнаружен',
    noProxyInconclusiveDetail:
      'Заголовок X-Forwarded-For соответствует прямому подключению (TRUSTED_PROXY_HOPS=0).',
    noProxyDetail: 'Запрос пришёл напрямую без X-Forwarded-For (TRUSTED_PROXY_HOPS=0).',
    notSeenTitle: (configured: number) =>
      `Задано TRUSTED_PROXY_HOPS=${configured}, но прокси не обнаружен`,
    notSeenDetail:
      'Вы открыли админку напрямую по локальному IP или значение TRUSTED_PROXY_HOPS завышено.',
    unsetTitle: (seen: number) => `Обнаружена цепочка из ${seen} прокси, но TRUSTED_PROXY_HOPS=0`,
    unsetDetail: (seen: number) =>
      `Укажите TRUSTED_PROXY_HOPS=${seen} для корректного определения IP посетителей.`,
    tooHighTitle: (configured: number, seen: number) =>
      `TRUSTED_PROXY_HOPS=${configured}, но обнаружено только ${seen} прокси`,
    tooHighDetail: (seen: number) => `Рекомендуемое значение для этого запроса: ${seen}.`,
    tooLowTitle: (configured: number, seen: number) =>
      `TRUSTED_PROXY_HOPS=${configured}, но цепочка содержит ${seen} прокси`,
    tooLowDetail: (seen: number) => `Рекомендуемое значение для этого запроса: ${seen}.`,
    okTitle: (configured: number) =>
      `TRUSTED_PROXY_HOPS=${configured} соответствует цепочке прокси`,
    okDetail: (seen: number) => `Заголовок X-Forwarded-For содержит записей: ${seen}.`,
  },
  cdn: {
    passwordTitle: 'CDN_URL задан, но фото отдаются с этого сервера',
    passwordDetail: 'Сайт защищён паролем, поэтому режим CDN отключён во избежание утечки кэша.',
    noHopsTitle: 'Режим CDN включён, но TRUSTED_PROXY_HOPS=0',
    noHopsDetail: (cdnUrl: string) =>
      `Фото отдаются через ${cdnUrl}. Укажите количество прокси в TRUSTED_PROXY_HOPS.`,
    okTitle: 'Режим CDN активен',
    okDetail: (cdnUrl: string) => `Фото и видео отдаются через ${cdnUrl}.`,
  },
  adminProxyAuth: {
    invalidHeaderTitle: 'ADMIN_AUTH_HEADER указан неверно и игнорируется',
    invalidHeaderDetail:
      'Укажите отдельный заголовок идентификации, например Remote-User, только из букв, цифр и дефисов. Вход в админку через прокси отключён до исправления.',
    noHopsTitle: 'Задан ADMIN_AUTH_HEADER, но TRUSTED_PROXY_HOPS=0',
    noHopsDetail: (header: string) =>
      `Вход в админку через заголовок ${header} отключён, пока TRUSTED_PROXY_HOPS=0, чтобы клиенты не могли его подделать. Укажите количество прокси перед приложением в TRUSTED_PROXY_HOPS.`,
    okTitle: (header: string) => `Вход в админку через обратный прокси включён (${header})`,
    okDetail:
      'Запросы с непустым значением этого заголовка считаются запросами администратора. Убедитесь, что обратный прокси удаляет копию заголовка от клиента.',
  },
  albumIds: {
    noneTitle: 'Альбомы не настроены',
    noneDetail: 'В gallery.yaml пока нет ни одного альбома.',
    missingTitle: (missing: number, total: number) =>
      `${missing} из ${total} ID альбомов не найдены в Immich`,
    missingDetail: (ids: string) => `Проверьте ID в gallery.yaml: ${ids}`,
    okTitle: (total: number) => `Все ${total} ID альбомов найдены в Immich`,
    okDetail: 'Каждый альбом из gallery.yaml существует в Immich.',
  },
  albumsShared: {
    okTitle: 'Все опубликованные альбомы расшарены в Immich',
    okDetail: 'Приватных альбомов среди опубликованных нет.',
    warnTitle: (n: number) => `Опубликованных альбомов без общего доступа в Immich: ${n}`,
    warnDetail: (names: string) => `Посетители всё равно видят их по списку gallery.yaml: ${names}`,
  },
  downloadMetadata: {
    okTitle: 'Скачиваемые файлы отдаются без GPS-меток',
    okDetail: (albums: number) =>
      `Оригиналы в ${albums} альбомах очищаются от геолокации при скачивании.`,
    warnTitle: (files: number) => `Файлов с сохранением исходных метаданных: ${files}`,
    warnDetail: (located: number, albums: string) =>
      `RAW, PNG, TIFF и WebP отдаются как есть с GPS-координатами: ${albums}`,
  },
  zoomRenditions: {
    okTitle: 'В Immich есть полноразмерные превью для зума',
    okDetail: (photos: number) => `HEIC/RAW снимков (${photos} шт.) поддерживают увеличение 1:1.`,
    missingTitle: (photos: number) =>
      `Для ${photos} фото недоступен зум: нет полноразмерных превью в Immich`,
    missingDetail: (albums: string) =>
      `Включите Full-size image (JPEG) в настройках Immich и запустите генерацию миниатюр: ${albums}`,
    formatTitle: (photos: number) =>
      `Для ${photos} фото формат полноразмерных превью в Immich не JPEG`,
    formatDetail: (contentType: string, albums: string) =>
      `Текущий формат: ${contentType || 'неизвестен'}. Укажите JPEG в настройках Immich: ${albums}`,
  },
  albumSlugs: {
    contextStandalone: 'альбомы в gallery.yaml',
    contextSubpage: (name: string) => `страница «${name}»`,
    collision: (context: string, names: string[], slug: string) =>
      `${context}: «${names.join('» и «')}» ведут на один адрес /${slug}`,
    errorTitle: (n: number) => `Обнаружено совпадений адресов (slug): ${n}`,
    errorDetail: (collisions: string) =>
      `Дублирующиеся альбомы недоступны по своей ссылке: ${collisions}`,
    okTitle: 'Конфликтов адресов альбомов нет',
    okDetail: 'Все альбомы имеют уникальные URL-идентификаторы.',
  },
  passwords: {
    labelSite: 'Пароль сайта',
    labelSubpage: (slug: string) => `Страница ${slug}`,
    labelAlbum: (slug: string) => `Альбом ${slug}`,
    labelJournal: (slug: string) => `Запись ${slug}`,
    bcryptTitle: (n: number) => `Устаревший хэш bcrypt у ${n} паролей`,
    bcryptDetail: (labels: string) =>
      `Пересохраните пароли в админке для перевода на scrypt: ${labels}`,
    plaintextTitle: (n: number) => `Паролей в открытом виде: ${n}`,
    plaintextDetail: (labels: string) =>
      `Любой, у кого есть доступ к файлам, видит пароль. Пересохраните страницу или настройку в админке, чтобы зашифровать в scrypt: ${labels}`,
    noneTitle: 'Пароли не заданы',
    noneDetail: 'На этом сайте нет разделов, защищённых паролем.',
    okTitle: (n: number) => `Все пароли (${n}) зашифрованы`,
    okDetail: 'Используется безопасное хэширование scrypt.',
  },
  legal: {
    fieldName: 'имя/название',
    fieldAddress: 'улица и дом',
    fieldZipCity: 'индекс и город',
    missing: (fields: string) => `Не заполнено: ${fields}.`,
    noEmail: 'Не указан email для правовой информации.',
    badContactUrl: 'Ссылка на форму связи игнорируется (должна начинаться с http:// или https://).',
    emailOnly:
      'Указан только email. Добавьте телефон или включите встроенную форму обратной связи.',
    gapsTitle: (n: number) => `Незаполненных полей в реквизитах: ${n}`,
    okTitle: 'Реквизиты заполнены полностью',
    okDetail: 'Имя, адрес, email и второй канал связи указаны.',
  },
  contact: {
    noNotifyTitle: 'Уведомления о новых сообщениях не настроены',
    noNotifyDetail:
      'Новые сообщения видны только в админке. Укажите URL ntfy для push-уведомлений.',
    badUrlTitle: 'Некорректный URL уведомлений',
    badUrlDetail: 'Адрес должен начинаться с http:// или https://.',
    okTitle: 'Уведомления формы связи работают',
    okDetail: 'Каждое новое сообщение отправляет уведомление.',
  },
  settingValues: {
    labels: {
      url: 'Адрес сайта',
      themeAccent: 'акцентный цвет',
      themeRadius: 'скругление углов',
      gridColumns: 'колонки сетки',
      gridGap: 'отступ сетки',
      retentionDays: 'срок хранения сообщений',
      navLinks: 'ссылки в шапке',
    },
    okTitle: 'Настройки используются без ошибок',
    okDetail: 'Адрес сайта, тема, сетка и ссылки в settings.yaml корректны.',
    oneIgnoredTitle: (name: string) => `Параметр «${name}» проигнорирован`,
    manyIgnoredTitle: (n: number) => `Проигнорировано параметров: ${n}`,
    ignoredDetail: (names: string) =>
      `В settings.yaml указаны некорректные значения для: ${names}.`,
  },
  privacy: {
    okTitle: 'Политика конфиденциальности опубликована',
    okDetail: 'Доступна по адресу /privacy и в подвале сайта.',
    missingTitle: 'Политика конфиденциальности не заполнена',
    switchedOffDetail: 'Текст заполнен, но страница /privacy отключена.',
    noTextDetail: 'Страница реквизитов включена, но текст политики конфиденциальности пуст.',
  },
  writable: {
    errorTitle: (n: number) => `Нет прав на запись для ${n} путей в content/`,
    errorDetail: (paths: string) =>
      `Сохранение настроек и бэкапов невозможно. Проверьте права на том: ${paths}`,
    okTitle: 'Каталог content/ доступен для записи',
    okDetail: 'Настройки, журнал и резервные копии доступны для записи.',
  },
  immichApi: {
    notConfiguredTitle: 'Не указан URL или API-ключ Immich',
    notConfiguredDetail:
      'Задайте IMMICH_API_URL и IMMICH_API_KEY или запустите мастер настройки /install.',
    failedTitle: (failed: number, total: number) =>
      `Ошибок при запросах к Immich: ${failed} из ${total}`,
    failedDetail: (endpoints: string) =>
      `Проверьте IMMICH_API_URL и API-ключ. Ошибки: ${endpoints}`,
    okTitle: 'Immich отвечает на все запросы Folio',
  },
  immichVersion: {
    okTitle: (version: string) => `Подключено к Immich v${version}`,
    okDetail: 'Поддерживаемая версия Immich (3.0 или новее).',
    unsupportedTitle: (version: string) => `Immich v${version} не поддерживается`,
    unsupportedDetail:
      'Immich Folio требует Immich 3.0 или новее. На более старых серверах альбомы загружаются без фото, а карта остаётся пустой.',
  },
  previewFormat: {
    jxlTitle: 'Immich отдаёт превью в формате JPEG XL',
    jxlDetail:
      'Превью JPEG XL не отображаются в браузерах без поддержки JXL, из-за чего карточки соцсетей для отдельных фото откатываются к тексту. В Immich выберите Administration › Settings › Image Settings › Preview image › Format: JPEG (в Immich 4.0+ это также создаёт Ultra HDR превью) и перегенерируйте миниатюры.',
  },
  contentPages: {
    takenTitle: (n: number) => `Конфликт адресов (slug) у ${n} текстовых страниц`,
    takenDetail: (reasons: string, missing: string) =>
      `${reasons} Переименуйте страницу в разделе «Страницы».${missing ? ` В меню также указаны отсутствующие страницы: ${missing}.` : ''}`,
    missingTitle: (n: number) => `В меню указано отсутствующих страниц: ${n}`,
    missingDetail: (list: string) =>
      `В gallery.yaml указана страница ${list}, но файл в content/pages/ отсутствует. Уберите её из меню или создайте страницу.`,
    okTitle: (n: number) => `Текстовых страниц: ${n}, все адреса свободны`,
    okDetail: (inMenu: number) => `Из них в меню: ${inMenu}.`,
  },
};
