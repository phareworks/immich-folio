/**
 * Config doctor findings (`lib/admin/doctor.ts`, `app/api/admin/doctor/route.ts`).
 * This file must stay import-free for `npm run doctor` (#521).
 */
export const doctor = {
  authSecret: {
    missingTitle: '未设置 AUTH_SECRET',
    missingDetail:
      '资源令牌和所有认证 Cookie 都使用每次重启重新生成的密钥签名，因此重启后链接和登录状态都会失效。请将 AUTH_SECRET 设为足够长的随机字符串。',
    shortTitle: (length: number) => `AUTH_SECRET 仅有 ${length} 个字符`,
    shortDetail: (min: number) =>
      `请至少使用 ${min} 个随机字符——它是所有资源令牌和认证 Cookie 的签名密钥。`,
    okTitle: '已设置 AUTH_SECRET',
    okDetail: (length: number) => `${length} 个字符。`,
  },

  proxyHops: {
    noProxyTitle: '未检测到反向代理',
    noProxyInconclusiveDetail:
      'X-Forwarded-For 中只有 Next 为直连请求填入的条目，符合 TRUSTED_PROXY_HOPS=0。',
    noProxyDetail: '此请求未携带 X-Forwarded-For，符合 TRUSTED_PROXY_HOPS=0。',
    notSeenTitle: (configured: number) =>
      `TRUSTED_PROXY_HOPS 设为 ${configured}，但此请求未经过代理`,
    notSeenDetail:
      '如果公开流量经过代理而您直连管理后台，则属正常；否则该值可能偏大，导致所有访客共享同一个限流桶。',
    unsetTitle: (seen: number) => `检测到 ${seen} 层代理链，但 TRUSTED_PROXY_HOPS 为 0`,
    unsetDetail: (seen: number) =>
      '客户端 IP 读取自客户端可伪造的请求头，限流可能被绕过。' +
      `请将 TRUSTED_PROXY_HOPS 设为 ${seen}（单层 nginx、Traefik 或 Caddy 设为 1）。`,
    tooHighTitle: (configured: number, seen: number) =>
      `TRUSTED_PROXY_HOPS 设为 ${configured}，但仅检测到 ${seen} 层代理`,
    tooHighDetail: (seen: number) =>
      `读取位置超出了代理链起点，客户端 IP 会退化为不可靠的值。根据此请求建议设为 ${seen}。`,
    tooLowTitle: (configured: number, seen: number) =>
      `TRUSTED_PROXY_HOPS 设为 ${configured}，但检测到 ${seen} 层代理链`,
    tooLowDetail: (seen: number) =>
      '客户端 IP 仍读取自代理链内部而非真实访客，该节点后的所有访客会共享同一个限流桶。' +
      `根据此请求建议设为 ${seen}。`,
    okTitle: (configured: number) => `TRUSTED_PROXY_HOPS=${configured} 与检测到的代理链一致`,
    okDetail: (seen: number) => `此请求的 X-Forwarded-For 携带了 ${seen} 个条目。`,
  },

  cdn: {
    passwordTitle: '已设置 CDN_URL，但照片仍由此服务器直接提供',
    passwordDetail:
      '站点已开启密码保护，而 CDN 会将缓存照片分发给任何持有链接的人，因此 CDN 模式保持关闭。请移除站点密码或取消设置 CDN_URL。',
    noHopsTitle: 'CDN 模式已开启，但 TRUSTED_PROXY_HOPS 为 0',
    noHopsDetail: (cdnUrl: string) =>
      `照片通过 ${cdnUrl} 分发，未设置 TRUSTED_PROXY_HOPS 时限流器会统计 CDN 边缘节点而非真实访客。请设为应用前方的代理层数（含 CDN）。`,
    okTitle: 'CDN 模式已开启',
    okDetail: (cdnUrl: string) => `照片和视频通过 ${cdnUrl} 分发。`,
  },

  adminProxyAuth: {
    invalidHeaderTitle: 'ADMIN_AUTH_HEADER 无效，已忽略',
    invalidHeaderDetail:
      '请使用 Remote-User 等专用身份标头，名称只能包含字母、数字和连字符。修复前反向代理管理员认证将保持禁用。',
    noHopsTitle: '已设置 ADMIN_AUTH_HEADER，但 TRUSTED_PROXY_HOPS 为 0',
    noHopsDetail: (header: string) =>
      `为防止直连客户端伪造请求头，TRUSTED_PROXY_HOPS 为 0 时通过 ${header} 的反向代理管理员认证保持禁用。请将 TRUSTED_PROXY_HOPS 设为应用前方的代理层数。`,
    okTitle: (header: string) => `反向代理管理员认证已启用 (${header})`,
    okDetail:
      '携带非空请求头值的请求将被视为已登录管理员。请确保反向代理会移除客户端自行发送的同名请求头。',
  },

  albumIds: {
    noneTitle: '未配置任何相册',
    noneDetail: 'gallery.yaml 中没有列出任何相册，画廊目前没有可展示的内容。',
    missingTitle: (missing: number, total: number) =>
      `${total} 个相册 ID 中有 ${missing} 个在 Immich 中不存在`,
    missingDetail: (ids: string) => `对应页面会静默显示为空。请检查 gallery.yaml：${ids}`,
    okTitle: (total: number) => `全部 ${total} 个相册 ID 均有效`,
    okDetail: 'gallery.yaml 中的每个相册在 Immich 中都存在。',
  },

  albumsShared: {
    okTitle: '所有已发布相册均已在 Immich 中共享',
    okDetail: '没有在 Immich 中仍为私密的已发布相册。',
    warnTitle: (n: number) => `有 ${n} 个已发布相册未在 Immich 中共享`,
    warnDetail: (names: string) =>
      '由于 gallery.yaml 白名单优先，它们仍会向访客展示。如非有意公开，请检查：' + names,
  },

  downloadMetadata: {
    okTitle: '下载的原图已移除 GPS 信息',
    okDetail: (albums: number) =>
      `这 ${albums} 个可下载相册中的所有原图均为 JPEG、HEIC、AVIF、MP4 或 MOV，分发时已移除位置信息。`,
    warnTitle: (files: number) => `有 ${files} 个可下载原图会保留全部元数据`,
    warnDetail: (located: number, albums: string) =>
      'RAW、DNG、PNG、TIFF、WebP 以及非 MP4/MOV 视频会原样分发，包括 GPS 坐标' +
      `${located ? `（其中 ${located} 个在 Immich 中包含位置信息）` : ''}。` +
      `如需保密位置信息，请关闭下载或移除这些文件：${albums}`,
  },

  zoomRenditions: {
    okTitle: 'Immich 已提供用于缩放的原图预览',
    okDetail: (photos: number) =>
      `启用缩放的相册中共有 ${photos} 张 HEIC、RAW 等格式照片将通过 Immich 的原图预览（已移除位置信息）提供缩放。`,
    missingTitle: (photos: number) => `有 ${photos} 张照片无法缩放：Immich 缺少原图预览`,
    missingDetail: (albums: string) =>
      'HEIC、RAW 等浏览器无法直接显示的格式需要通过 Immich 的原图预览缩放，目前尚未生成（抽样检查）。' +
      '请在 Immich 中开启 Administration › Settings › Image Settings › Full-size image (JPEG)，并运行 Generate Thumbnails 任务。相册：' +
      albums,
    formatTitle: (photos: number) => `有 ${photos} 张照片无法缩放：Immich 的原图预览格式不是 JPEG`,
    formatDetail: (contentType: string, albums: string) =>
      `Immich 当前将原图预览渲染为 ${contentType || '未知格式'}，` +
      '缩放功能仅支持 JPEG（可移除位置元数据，WebP 暂不支持）。' +
      '请将 Administration › Settings › Image Settings › Full-size image › Format 设为 JPEG，并运行 Generate Thumbnails 任务。相册：' +
      albums,
  },

  albumSlugs: {
    contextStandalone: 'gallery.yaml 相册',
    contextSubpage: (name: string) => `页面“${name}”`,
    collision: (context: string, names: string[], slug: string) =>
      `${context}：“${names.join('”和“')}”都解析为 /${slug}`,
    errorTitle: (n: number) => `发现 ${n} 处相册别名冲突`,
    errorDetail: (collisions: string) =>
      `发生冲突时，排在后面的相册无法通过自己的 URL 访问，且设置会沿用前者。${collisions}`,
    okTitle: '无相册别名冲突',
    okDetail: '同一 URL 前缀下的所有相册都拥有唯一别名。',
  },

  passwords: {
    labelSite: '站点密码',
    labelSubpage: (slug: string) => `页面 ${slug}`,
    labelAlbum: (slug: string) => `相册 ${slug}`,
    labelJournal: (slug: string) => `日志 ${slug}`,
    bcryptTitle: (n: number) => `有 ${n} 个密码仍使用 bcrypt`,
    bcryptDetail: (labels: string) =>
      '已移除 bcrypt 支持，这些密码无法解锁。请先临时改为明文并登录一次，然后将日志中的 scrypt: 哈希粘贴回去：' +
      labels,
    plaintextTitle: (n: number) => `有 ${n} 个密码以明文保存`,
    plaintextDetail: (labels: string) =>
      '任何能读取配置文件的人都能看到密码。在管理后台保存一次即可自动哈希化；手动编辑的文件请先登录一次并使用服务器日志输出的 scrypt: 哈希：' +
      labels,
    noneTitle: '未配置任何密码',
    noneDetail: '站点上没有受密码保护的内容。',
    okTitle: (n: number) => `全部 ${n} 个密码均已哈希化`,
    okDetail: '所有已配置的密码均使用 scrypt: 哈希。',
  },

  legal: {
    fieldName: '姓名 / 企业名称',
    fieldAddress: '街道地址',
    fieldZipCity: '邮编与城市',
    missing: (fields: string) => `缺少：${fields}。`,
    noEmail: '缺少电子邮箱；§ 5 DDG 要求必须提供。',
    badContactUrl: '联系表单 URL 未以 http(s):// 开头，已被忽略。',
    emailOnly: '电子邮箱是唯一的联系方式。请添加电话号码、联系表单 URL 或启用内置联系表单。',
    gapsTitle: (n: number) => `法律声明 (Impressum) 缺少 ${n} 项信息`,
    okTitle: '法律声明 (Impressum) 信息完整',
    okDetail: '已填写姓名、地址、电子邮箱及第二种联系方式。',
  },

  contact: {
    noNotifyTitle: '联系表单消息未配置通知',
    noNotifyDetail: '新消息只会出现在管理后台的“消息”中。请设置 ntfy URL 以接收推送通知。',
    badUrlTitle: '联系通知 URL 已被忽略',
    badUrlDetail: '未以 http(s):// 开头，因此不会发送通知。',
    okTitle: '联系表单通知已启用',
    okDetail: '每条新消息都会触发通知。',
  },

  settingValues: {
    labels: {
      url: '站点 URL',
      themeAccent: '强调色',
      themeRadius: '圆角半径',
      gridColumns: '网格列数',
      gridGap: '网格间距',
      retentionDays: '消息保留天数',
      navLinks: '顶部链接',
    },
    okTitle: '所有设置均已按配置生效',
    okDetail: 'settings.yaml 中的站点 URL、主题、网格、消息保留天数和顶部链接全部有效。',
    oneIgnoredTitle: (name: string) => `设置项“${name}”已被忽略`,
    manyIgnoredTitle: (n: number) => `有 ${n} 项设置被忽略`,
    ignoredDetail: (names: string) =>
      `settings.yaml 中以下字段的值无法使用：${names}。站点已回退为默认值或最接近的允许值，请打开对应设置查看要求。`,
  },

  privacy: {
    okTitle: '隐私政策已发布',
    okDetail: '在 /privacy 展示并在页脚提供链接。',
    missingTitle: '暂无隐私政策',
    switchedOffDetail: '正文已存在，但隐私页面已关闭，因此 /privacy 返回 404。',
    noTextDetail:
      '已开启法律声明 (Impressum)，但 /privacy 尚无正文。可在设置 → 联系与法律信息中查看站点处理的数据清单作为参考。',
  },

  writable: {
    errorTitle: (n: number) => `有 ${n} 个内容路径不可写`,
    errorDetail: (paths: string) =>
      `管理后台保存与备份将会失败。请检查挂载卷的权限与属主：${paths}`,
    okTitle: 'content/ 可写',
    okDetail: '可以正常保存配置、日志和备份。',
  },

  immichApi: {
    notConfiguredTitle: '未配置 Immich URL 或 API 密钥',
    notConfiguredDetail: '请设置 IMMICH_API_URL 和 IMMICH_API_KEY，或访问 /install 运行安装向导。',
    failedTitle: (failed: number, total: number) => `${total} 个 Immich 请求中有 ${failed} 个失败`,
    failedDetail: (endpoints: string) =>
      `请检查 IMMICH_API_URL 和 API 密钥。失败的接口：${endpoints}`,
    okTitle: 'Immich 正常响应了 Folio 的全部请求',
  },

  immichVersion: {
    okTitle: (version: string) => `已连接到 Immich v${version}`,
    okDetail: '受支持的 Immich 版本（3.0 或更高）。',
    unsupportedTitle: (version: string) => `不支持 Immich v${version}`,
    unsupportedDetail:
      'Immich Folio 需要 Immich 3.0 或更高版本。在旧版服务器上，相册会无法加载照片，地图也会保持空白。',
  },

  previewFormat: {
    jxlTitle: 'Immich 正在提供 JPEG XL 预览图',
    jxlDetail:
      'JPEG XL 预览图在不支持 JXL 的浏览器中无法显示，并会导致单张照片的社交分享卡片回退为纯文本。' +
      '请在 Immich 中将 Administration › Settings › Image Settings › Preview image › Format 设为 JPEG（Immich 4.0+ 仍会生成 Ultra HDR 预览图），然后重新生成缩略图。',
  },

  contentPages: {
    takenTitle: (n: number) => `有 ${n} 个内容页面的别名已被占用`,
    takenDetail: (reasons: string, missing: string) =>
      reasons +
      ' 请在“页面”中重命名以便访客访问。' +
      (missing ? ` 菜单中还列出了缺失的页面：${missing}。` : ''),
    missingTitle: (n: number) => `菜单中引用了 ${n} 个缺失的页面`,
    missingDetail: (list: string) =>
      `gallery.yaml 引用了 ${list}，但 content/pages/ 中没有对应文件。菜单会跳过该项；请移除引用或创建页面。`,
    okTitle: (n: number) => `共 ${n} 个内容页面，别名均无冲突`,
    okDetail: (inMenu: number) => `其中 ${inMenu} 个显示在菜单中。`,
  },
};
