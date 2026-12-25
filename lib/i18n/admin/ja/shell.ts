/**
 * The panel's frame: sign-in, the sidebar, the status dropdown, the floating
 * save bar and the overview at /admin.
 */
export const shell = {
  gate: {
    loading: '管理パネルを読み込み中',
    disabledTitle: '管理パネル',
    disabledBody: '管理パネルは無効です。環境変数に {env} を設定して有効化してください。',
    sessionExpired: 'セッションの有効期限が切れました。もう一度ログインしてください。',
    proxyUnauthorizedTitle: '管理者アクセスが必要です',
    proxyUnauthorizedBody:
      '認証はリバースプロキシによって管理されています。プロキシ経由でサインインしてページを再読み込みしてください。',
  },

  login: {
    subtitle: '管理パネル',
    password: 'パスワード',
    passwordPlaceholder: '管理者パスワードを入力',
    signIn: 'ログイン',
    signingIn: 'ログイン中...',
    failed: 'ログインに失敗しました',
    connectionError: '接続エラー',
  },

  nav: {
    groups: {
      content: 'コンテンツ',
      visitors: '訪問者',
      site: 'サイト',
      system: 'システム',
    },
    overview: '概要',
    pages: 'ページ',
    journal: 'ジャーナル',
    messages: 'メッセージ',
    proofing: 'プルーフィング',
    analytics: 'アクセス解析',
    settings: '設定',
    diagnostics: '診断',
    help: 'ヘルプ',
    unread: (n: number) => `未読 ${n}件`,
  },

  sidebar: {
    skipToContent: '本文へスキップ',
    landmark: '管理',
    expand: 'サイドバーを展開',
    collapse: 'サイドバーを折りたたむ',
    expandShort: '展開',
    brandSub: '管理',
    openMenu: 'メニューを開く',
    closeMenu: 'メニューを閉じる',
    viewSite: 'サイトを表示',
    viewSiteTitle: '新しいタブでサイトを開く（キャッシュを回避）',
    backups: 'バックアップ',
    backupsTitle: '設定バックアップの管理と復元',
    reload: '再読み込み',
    reloadTitle: '設定を再読み込みしてキャッシュを消去',
    reloadFailed: (status: number) => `再読み込みに失敗しました (HTTP ${status})。`,
    reloadSuccess: '設定を再読み込みし、キャッシュを消去しました。',
    reloadNetworkError: 'サーバーに接続できなかったため再読み込みできませんでした。',
    signOut: 'ログアウト',
    proxyAuth: 'プロキシ認証',
    proxyAuthTitle: 'リバースプロキシによって認証されています',
  },

  status: {
    showTitle: 'システムステータスを表示',
    heading: 'システム診断',
    refreshTitle: '診断を更新',
    checking: '確認中…',
    missingCredentials:
      'Immich URL または API キーが未設定です。{apiUrl} と {apiKey} を設定するか、{wizard}を実行してください。',
    noGallery:
      '{file} がまだないため、公開サイトに表示するものがありません。下でページを追加するか、{wizard}を実行してください（ワンタイムトークンはサーバーログに出力されます）。',
    setupWizard: 'セットアップウィザード',
    immich: 'Immich 接続',
    connected: '接続済み',
    disconnected: '未接続',
    config: '設定の整合性',
    configValid: '有効',
    configDegraded: '要確認',
    configNotSetUp: '未設定',
    backups: '設定バックアップ',
    backupCount: (n: number) => `${n}件`,
    latestBackup: '最新バックアップ',
    cache: 'メモリキャッシュ',
    cacheItems: (n: number) => `${n}件`,
    version: 'バージョン',
    updateAvailable: (version: string) => `バージョン ${version} が利用可能です`,
    openDiagnostics: '診断を開く',
  },

  health: {
    checking: '確認中...',
    setupIncomplete: 'セットアップ未完了',
    degraded: 'システム低下',
    needsAttention: '要確認',
    checkDiagnostics: '診断を確認',
    ok: 'システム正常',
    unknown: 'ステータス不明',
  },

  loadState: {
    retry: '再試行',
    loading: '読み込み中',
  },

  draft: {
    subjects: {
      settings: '設定',
      about: 'プロフィールページ',
      privacy: 'プライバシーポリシー',
      pageStructure: 'ページ構成',
      page: 'ページ',
      entry: '記事',
    },
    restored: (subject: string) =>
      `${subject}の未保存の変更を復元しました。まだ保存されていません。`,
    stale: (subject: string) =>
      `${subject}の未保存の変更がありますが、その後別の場所で保存されています。復元して保存するとそのバージョンを上書きします。`,
    discardChanges: '変更を破棄',
    ok: 'OK',
    restore: '変更を復元',
    discardThem: '破棄する',
  },

  conflict: {
    subjects: {
      settings: '設定ファイル',
      about: 'プロフィールページ',
      privacy: 'プライバシーポリシー',
      pageStructure: 'ページ構成 (gallery.yaml)',
      page: 'このページ',
      entry: 'この記事',
    },
    title: '別の場所で変更されました',
    message: (subject: string) =>
      `${subject}は開いたあとに別のタブ・端末・手編集またはバックアップ復元で変更されています。このまま保存するとその変更を上書きします。`,
    overwrite: '構わず上書き',
    reload: '再読み込み（自分の変更を破棄）',
    keepEditing: '編集を続ける',
  },

  fetch: {
    loadFailed: (status: number, detail: string) =>
      detail
        ? `読み込めませんでした (HTTP ${status}): ${detail}。`
        : `読み込めませんでした (HTTP ${status})。`,
    unreachable: 'サーバーに接続できませんでした。',
  },

  notifications: {
    dismiss: '閉じる',
  },

  saveBar: {
    unsaved: '未保存の変更があります',
    discard: '変更を破棄',
    preview: 'サイトをプレビュー',
    previewTitle: '新しいタブでサイトを開く（キャッシュを回避）',
    previewTitleDirty:
      '最後に保存されたバージョンを開きます。変更を反映するには先に保存してください',
    saving: '保存中...',
    visitPage: 'ページを開く',
  },

  overview: {
    kicker: '概要',
    goodNight: 'おやすみなさい',
    goodMorning: 'おはようございます',
    goodAfternoon: 'こんにちは',
    goodEvening: 'こんばんは',
    needsLook: (n: number) => `${n}件の確認事項があります。`,
    allInOrder: 'すべて正常です。',
    checking: 'サイトを確認中…',
    viewSite: 'サイトを表示',
    editPages: 'ページを編集',
    attention: '要確認',
    unreadMessages: (n: number) => `未読メッセージ ${n}件`,
    from: (names: string) => `差出人: ${names}`,
    open: '開く',
    calm: '保留中の項目はありません。新しいメッセージや問題がここに表示されます。',
    glance: 'サマリー',
    pages: 'ページ',
    switchedOff: (n: number) => `${n}件無効`,
    allPublished: 'すべて公開中',
    heroPhotos: 'ヒーロー写真',
    onHomePage: 'トップページに表示中',
    journal: 'ジャーナル',
    drafts: (n: number) => `下書き ${n}件`,
    noDrafts: '下書きなし',
    views7: '閲覧数 · 7日間',
    cookieless: 'Cookie 不使用',
    quickActions: 'クイックアクション',
    newEntry: '新規ジャーナル記事',
    messages: 'メッセージ',
    theme: 'テーマ',
    diagnostics: '診断',
  },
};
