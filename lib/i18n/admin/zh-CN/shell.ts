/**
 * The panel's frame: sign-in, the sidebar, the status dropdown, the floating
 * save bar and the overview at /admin.
 */
export const shell = {
  gate: {
    loading: '正在加载管理后台',
    disabledTitle: '管理后台',
    disabledBody: '管理后台未启用。请在环境变量中设置 {env} 以激活。',
    sessionExpired: '登录已过期，请重新登录。',
    proxyUnauthorizedTitle: '需要管理员权限',
    proxyUnauthorizedBody: '身份验证由反向代理管理。请通过反向代理登录后刷新此页面。',
  },

  login: {
    subtitle: '管理后台',
    password: '密码',
    passwordPlaceholder: '输入管理员密码',
    signIn: '登录',
    signingIn: '正在登录...',
    failed: '登录失败',
    connectionError: '连接错误',
  },

  nav: {
    groups: {
      content: '内容',
      visitors: '访客',
      site: '站点',
      system: '系统',
    },
    overview: '概览',
    pages: '页面',
    journal: '日志',
    messages: '消息',
    proofing: '选片',
    analytics: '统计',
    settings: '设置',
    diagnostics: '诊断',
    help: '帮助',
    unread: (n: number) => `${n} 条未读`,
  },

  sidebar: {
    skipToContent: '跳至正文',
    landmark: '管理',
    expand: '展开侧边栏',
    collapse: '收起侧边栏',
    expandShort: '展开',
    brandSub: '管理',
    openMenu: '打开菜单',
    closeMenu: '关闭菜单',
    viewSite: '查看站点',
    viewSiteTitle: '在新标签页打开站点（绕过缓存）',
    backups: '备份',
    backupsTitle: '管理与恢复配置备份',
    reload: '重新加载',
    reloadTitle: '重读配置并清空缓存',
    reloadFailed: (status: number) => `重新加载失败 (HTTP ${status})。`,
    reloadSuccess: '配置已重新加载，缓存已清空。',
    reloadNetworkError: '无法连接服务器以重新加载。',
    signOut: '退出登录',
    proxyAuth: '代理认证',
    proxyAuthTitle: '已通过反向代理完成身份验证',
  },

  status: {
    showTitle: '显示系统状态',
    heading: '系统诊断',
    refreshTitle: '刷新诊断',
    checking: '正在检查…',
    missingCredentials:
      '未配置 Immich URL 或 API 密钥。请设置 {apiUrl} 和 {apiKey}，或运行{wizard}。',
    noGallery:
      '尚无 {file}，公开站点暂无内容可展示。请在下方添加页面，或运行{wizard}（一次性令牌会输出到服务器日志）。',
    setupWizard: '安装向导',
    immich: 'Immich 连接',
    connected: '已连接',
    disconnected: '未连接',
    config: '配置完整性',
    configValid: '有效',
    configDegraded: '降级',
    configNotSetUp: '未配置',
    backups: '配置备份',
    backupCount: (n: number) => `${n} 份备份`,
    latestBackup: '最新备份',
    cache: '内存缓存',
    cacheItems: (n: number) => `${n} 项`,
    version: '版本',
    updateAvailable: (version: string) => `有新版本 ${version} 可用`,
    openDiagnostics: '打开诊断',
  },

  health: {
    checking: '检查中...',
    setupIncomplete: '配置未完成',
    degraded: '系统异常',
    needsAttention: '需要关注',
    checkDiagnostics: '查看诊断',
    ok: '系统正常',
    unknown: '状态未知',
  },

  loadState: {
    retry: '重试',
    loading: '加载中',
  },

  draft: {
    subjects: {
      settings: '设置',
      about: '关于页面',
      privacy: '隐私政策',
      pageStructure: '页面结构',
      page: '页面',
      entry: '文章',
    },
    restored: (subject: string) => `已恢复您对${subject}的未保存更改，尚未正式保存。`,
    stale: (subject: string) =>
      `您有此前未保存的${subject}更改，但该内容之后已在别处被保存。恢复并保存将会覆盖该版本。`,
    discardChanges: '放弃更改',
    ok: '知道了',
    restore: '恢复我的更改',
    discardThem: '放弃更改',
  },

  conflict: {
    subjects: {
      settings: '配置文件',
      about: '关于页面',
      privacy: '隐私政策',
      pageStructure: '页面结构 (gallery.yaml)',
      page: '此页面',
      entry: '此文章',
    },
    title: '内容已在别处修改',
    message: (subject: string) =>
      `${subject}在您打开后已被修改（可能来自其他标签页、设备、手动编辑或备份恢复）。现在保存将覆盖该修改。`,
    overwrite: '仍然覆盖',
    reload: '重新加载（放弃我的更改）',
    keepEditing: '继续编辑',
  },

  fetch: {
    loadFailed: (status: number, detail: string) =>
      detail ? `加载失败 (HTTP ${status})：${detail}。` : `加载失败 (HTTP ${status})。`,
    unreachable: '无法连接到服务器。',
  },

  notifications: {
    dismiss: '关闭',
  },

  saveBar: {
    unsaved: '有未保存的更改',
    discard: '放弃更改',
    preview: '预览站点',
    previewTitle: '在新标签页打开站点（绕过缓存）',
    previewTitleDirty: '打开上次保存的版本——如需预览新更改请先保存',
    saving: '保存中...',
    visitPage: '访问页面',
  },

  overview: {
    kicker: '概览',
    goodNight: '晚安',
    goodMorning: '早上好',
    goodAfternoon: '下午好',
    goodEvening: '晚上好',
    needsLook: (n: number) => `有 ${n} 项内容值得查看。`,
    allInOrder: '一切就绪。',
    checking: '正在检查站点…',
    viewSite: '查看站点',
    editPages: '编辑页面',
    attention: '需要关注',
    unreadMessages: (n: number) => `${n} 条未读消息`,
    from: (names: string) => `来自 ${names}`,
    open: '打开',
    calm: '暂无待办事项。新消息和诊断问题会显示在这里。',
    glance: '一目了然',
    pages: '页面',
    switchedOff: (n: number) => `${n} 个已停用`,
    allPublished: '全部已发布',
    heroPhotos: '首屏照片',
    onHomePage: '显示在首页',
    journal: '日志',
    drafts: (n: number) => `${n} 篇草稿`,
    noDrafts: '无草稿',
    views7: '浏览量 · 近 7 天',
    cookieless: '无 Cookie 统计',
    quickActions: '快捷操作',
    newEntry: '新建日志文章',
    messages: '消息',
    theme: '主题',
    diagnostics: '诊断',
  },
};
