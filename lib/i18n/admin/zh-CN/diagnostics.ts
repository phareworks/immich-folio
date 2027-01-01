/**
 * The diagnostics page (`app/admin/components/DiagnosticsView.tsx`).
 */
export const diagnostics = {
  groups: {
    connection: '连接',
    security: '安全',
    content: '内容',
  },

  levels: {
    ok: '正常',
    warn: '待检查',
    error: '异常',
  },

  fixes: {
    howToSetIt: '如何设置',
    cdnSetup: 'CDN 配置',
    openSettings: '打开设置',
    openPages: '打开页面',
    openInPages: '在页面中打开',
    howToFix: '修复方法',
    howToSetUp: '如何配置',
    apiKeyPermissions: 'API 密钥权限',
  },

  altText: {
    captionsOffTitle: '未将照片描述用作替代文本',
    captionsOffDetail:
      '设置 → 常规中关闭了“照片描述”，因此无论 Immich 中是否填写，站点的所有照片替代文本都会为空。',
    unreadable: (n: number) => ` 有 ${n} 个相册无法读取，未计入统计。`,
    allTitle: (total: number) => `全部 ${total} 张已发布照片均已有替代文本`,
    allDetail: (unreadable: string) => `每张照片都携带其 Immich 描述。${unreadable}`,
    missingTitle: (n: number) => `有 ${n} 张已发布照片缺少替代文本`,
    missingDetail: (unreadable: string) =>
      `Folio 使用 Immich 描述作为替代文本。缺失时，读屏软件和搜索引擎无法获取照片信息。${unreadable}`,
    pendingTitle: '正在检查替代文本…',
    pendingDetail: '正在读取所有已发布相册，大型图库需要稍等片刻。',
    failedTitle: '无法检查替代文本',
    failedDetail: '相册未能加载。如果 Immich 连接已断开，请在恢复后重试。',
    coverage: (described: number, total: number, percent: number) =>
      `已描述 ${described} / ${total} 张 · ${percent}%`,
    albumMissing: (missing: number, total: number) => `缺失 ${missing} / ${total} 张`,
    openInImmich: (fileName: string) => `${fileName} — 在 Immich 中打开`,
    more: (n: number) => `另有 ${n} 张`,
    showPhotos: '显示照片',
    hidePhotos: '隐藏照片',
    noteAdd: '请在 Immich 中添加描述，然后点击顶部栏的“重新加载”。',
    noteExternal: '照片将在 Immich 的外部域名 {url} 打开。',
    noteInternal:
      '照片将在 {url} 打开——这是 Folio 访问 Immich 的地址，浏览器可能无法直接打开。请在 Immich（Administration → Settings → Server）中设置 {setting}。',
    externalDomain: 'External domain',
  },

  header: {
    kicker: '系统',
    checking: '正在检查…',
    allClear: '一切正常，无需处理',
    attention: (n: number, total: number) => `${total} 项检查中有 ${n} 项需要关注`,
    lastRun: (date: string) => `上次运行：${date}`,
    running: '正在运行检查…',
    runAgain: '重新检查',
    copyTitle: 'Markdown 格式，可直接粘贴到 Issue 中',
    copy: '复制报告',
    copied: '已复制',
  },

  errors: {
    failed: (reason: string) => `诊断失败。${reason}`,
    copyFailed: '无法复制——浏览器拒绝了剪贴板权限。',
  },

  report: {
    heading: 'Immich Folio 诊断报告',
    version: (version: string) => `版本 ${version}`,
  },

  vitals: {
    aria: '概览',
    immich: 'Immich',
    connected: '已连接',
    disconnected: '未连接',
    config: '配置',
    valid: '有效',
    invalid: '无效',
    notSetUp: '未配置',
    backups: '备份',
    latest: (date: string) => `最新：${date}`,
    noneYet: '暂无',
    version: '版本',
    available: (version: string) => `有新版本 ${version}`,
    upToDate: '已是最新',
  },

  needsAttention: '需要关注',

  storage: {
    title: '存储与缓存',
    backupsTitle: (n: number) => `${n} 个配置备份`,
    backupsDetail: '每次在管理后台保存前自动生成，每个文件保留最近 10 份。',
    manageBackups: '管理备份',
    cacheTitle: (n: number) => `内存缓存中有 ${n} 项`,
    cacheDetail:
      '来自 Immich 的相册列表和照片元数据。重新加载会清空缓存并重读配置（仅下次访问稍慢）。',
    diskCacheOffTitle: '磁盘图片缓存已关闭',
    diskCacheOffDetail: '设置 CACHE_DIR 可在重启后将缩略图和预览图持久化缓存在磁盘上。',
    diskCacheTitle: (entries: number, usedMb: string, maxMb: string) =>
      `磁盘缓存中有 ${entries} 张图片 (${usedMb} / ${maxMb} MB)`,
    diskCacheDetail: (hits: number, misses: number) =>
      hits + misses > 0
        ? `命中率 ${Math.round((hits / (hits + misses)) * 100)}%（${hits} 次命中，${misses} 次未命中）。重新加载时会与内存缓存一并清空。`
        : '缩略图和预览图已缓存在磁盘上。重新加载时会与内存缓存一并清空。',
    diskCachePrewarming: (warmed: number, queued: number) =>
      `正在后台预热（已加载 ${warmed} 张，排队 ${queued} 张）。`,
    diskCachePrewarmed: (warmed: number, skipped: number) =>
      `上次预热：已加载 ${warmed} 张，${skipped} 张已缓存。`,
    diskCachePrewarmFailed: (failed: number) => `预热期间有 ${failed} 张失败。`,
    clearing: '正在重新加载…',
    clearCache: '重新加载',
    clearCacheSuccess: '缓存已清空，配置已重新加载。',
    clearCacheFailed: (status: number) => `无法清空缓存 (HTTP ${status})。`,
    clearCacheNetworkError: '无法连接服务器以清空缓存。',
  },

  uploadLogs: {
    title: '访客上传',
    summaryTitle: (succeeded: number, duplicates: number, failed: number) =>
      `访客上传：成功 ${succeeded}，重复 ${duplicates}，失败 ${failed}`,
    emptyDetail: '自服务器启动以来未记录上传错误。',
    recentDetail: (shown: number) =>
      `显示内存中最近 ${shown} 次失败的上传尝试。完整日志也会写入容器的 stdout/stderr。`,
    showLog: '显示错误',
    hideLog: '隐藏错误',
    clear: '清除日志',
    clearing: '正在清除…',
    clearSuccess: '上传日志已清除。',
    clearFailed: (status: number) => `无法清除上传日志 (HTTP ${status})。`,
    clearNetworkError: '无法连接服务器以清除上传日志。',
    networkError: '网络',
    reportHeading: '最近的访客上传错误',
  },

  banner: {
    heading: '管理员诊断：页面加载到 0 张照片',
    leadPath: (path: string) => `页面 ${path} 已在画廊配置中启用`,
    leadAlbums: (count: number) => `（已配置 ${count} 个相册）`,
    leadEnd: '，但 Immich 未返回任何可访问的相册或资源。',
    checklistTitle: '可能的原因与排查清单：',
    causeVisibilityTitle: 'Immich 中的相册访问权限：',
    causeVisibilityDetail: '请确认配置的相册在 Immich 中仍然存在，且当前 API 密钥有读取权限。',
    causeCacheTitle: '缓存延迟：',
    causeCacheDetail: '若刚添加相册或更改权限，请点击下方“强制重新加载”。',
    causeUuidTitle: '相册 UUID：',
    causeUuidDetail: '请在页面构建器中核对相册 UUID 是否与 Immich 相册 ID 一致。',
    reloadFresh: '强制重新加载 (?fresh=1)',
    openPages: '打开页面构建器',
    backToGallery: '返回画廊',
    reasonAlbumNotFound: (albumSlug: string) =>
      `找不到相册“${albumSlug}”，或 Immich 未返回任何资源。`,
    reasonSingleAlbumEmpty: (albumName: string) =>
      `找不到单个相册“${albumName}”，或其中有 0 个资源。`,
    reasonStandaloneNotFound: (slug: string) =>
      `在已发布的 Immich 相册中找不到独立相册别名“${slug}”。`,
  },
};
