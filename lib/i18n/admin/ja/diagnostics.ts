/**
 * The diagnostics page (`app/admin/components/DiagnosticsView.tsx`).
 */
export const diagnostics = {
  groups: {
    connection: '接続',
    security: 'セキュリティ',
    content: 'コンテンツ',
  },

  levels: {
    ok: 'OK',
    warn: '要確認',
    error: '問題あり',
  },

  fixes: {
    howToSetIt: '設定方法',
    cdnSetup: 'CDN 設定',
    openSettings: '設定を開く',
    openPages: 'ページを開く',
    openInPages: 'ページで開く',
    howToFix: '修正方法',
    howToSetUp: 'セットアップ方法',
    apiKeyPermissions: 'API キーの権限',
  },

  altText: {
    captionsOffTitle: '写真の説明が代替テキストに使用されていません',
    captionsOffDetail:
      '設定 → 一般で「写真の説明」がオフになっているため、Immich 側の値にかかわらず、すべての写真の代替テキストが空になります。',
    unreadable: (n: number) => ` ${n}件のアルバムを読み込めなかったため集計対象外です。`,
    allTitle: (total: number) => `公開中の全${total}枚の写真に代替テキストがあります`,
    allDetail: (unreadable: string) =>
      `すべての写真に Immich の説明文が設定されています。${unreadable}`,
    missingTitle: (n: number) => `公開中の${n}枚の写真に代替テキストがありません`,
    missingDetail: (unreadable: string) =>
      `Folio は Immich の説明文を代替テキストに使用します。未設定の場合、スクリーンリーダーや検索エンジンに情報が伝わりません。${unreadable}`,
    pendingTitle: '代替テキストを確認中…',
    pendingDetail:
      '公開中のすべてのアルバムを読み込んでいます。ライブラリが大きい場合は少し時間がかかります。',
    failedTitle: '代替テキストを確認できませんでした',
    failedDetail:
      'アルバムを読み込めませんでした。Immich との接続が切れている場合は、復旧後に再度お試しください。',
    coverage: (described: number, total: number, percent: number) =>
      `${total}枚中 ${described}枚に説明あり · ${percent}%`,
    albumMissing: (missing: number, total: number) => `${total}枚中 ${missing}枚が未設定`,
    openInImmich: (fileName: string) => `${fileName} — Immich で開く`,
    more: (n: number) => `他 ${n}件`,
    showPhotos: '写真を表示',
    hidePhotos: '写真を隠す',
    noteAdd: 'Immich で説明を追加し、上部バーの「再読み込み」を押してください。',
    noteExternal: '写真は Immich の外部ドメイン {url} で開きます。',
    noteInternal:
      '写真は {url} で開きます。これは Folio から Immich への接続アドレスであり、ブラウザからは開けない場合があります。Immich（Administration → Settings → Server）で {setting} を設定してください。',
    externalDomain: 'External domain',
  },

  header: {
    kicker: 'システム',
    checking: '確認中…',
    allClear: '対応が必要な項目はありません',
    attention: (n: number, total: number) => `${total}件中 ${n}件のチェックに確認が必要です`,
    lastRun: (date: string) => `最終実行: ${date}`,
    running: 'チェックを実行中…',
    runAgain: '再実行',
    copyTitle: 'Issue にそのまま貼り付けられる Markdown 形式',
    copy: 'レポートをコピー',
    copied: 'コピーしました',
  },

  errors: {
    failed: (reason: string) => `診断に失敗しました。${reason}`,
    copyFailed: 'コピーできませんでした。ブラウザがクリップボードへのアクセスを拒否しました。',
  },

  report: {
    heading: 'Immich Folio 診断レポート',
    version: (version: string) => `バージョン ${version}`,
  },

  vitals: {
    aria: '概要',
    immich: 'Immich',
    connected: '接続済み',
    disconnected: '未接続',
    config: '設定',
    valid: '有効',
    invalid: '無効',
    notSetUp: '未設定',
    backups: 'バックアップ',
    latest: (date: string) => `最新: ${date}`,
    noneYet: 'まだありません',
    version: 'バージョン',
    available: (version: string) => `${version} が利用可能`,
    upToDate: '最新',
  },

  needsAttention: '要対応',

  storage: {
    title: 'ストレージとキャッシュ',
    backupsTitle: (n: number) => `設定バックアップ ${n}件`,
    backupsDetail: '管理画面での保存前に作成されます（ファイルごとに最大10件）。',
    manageBackups: 'バックアップを管理',
    cacheTitle: (n: number) => `メモリキャッシュに ${n}件保存中`,
    cacheDetail:
      'Immich のアルバム一覧と写真メタデータです。再読み込みするとキャッシュを消去し設定を読み直します（次の表示のみ少し遅くなります）。',
    diskCacheOffTitle: 'ディスク画像キャッシュは無効です',
    diskCacheOffDetail:
      'CACHE_DIR を設定すると、サムネイルとプレビューを再起動後もディスクに保持できます。',
    diskCacheTitle: (entries: number, usedMb: string, maxMb: string) =>
      `ディスクキャッシュに ${entries}件保存中 (${usedMb} / ${maxMb} MB)`,
    diskCacheDetail: (hits: number, misses: number) =>
      hits + misses > 0
        ? `ヒット率 ${Math.round((hits / (hits + misses)) * 100)}% (${hits} ヒット, ${misses} ミス)。再読み込み時にメモリキャッシュと一緒に消去されます。`
        : 'サムネイルとプレビューをディスクに保存します。再読み込み時にメモリキャッシュと一緒に消去されます。',
    diskCachePrewarming: (warmed: number, queued: number) =>
      `バックグラウンドで事前読み込み中 (${warmed}件完了, ${queued}件待機)。`,
    diskCachePrewarmed: (warmed: number, skipped: number) =>
      `前回の事前読み込み: ${warmed}件完了, ${skipped}件はキャッシュ済み。`,
    diskCachePrewarmFailed: (failed: number) => `事前読み込みで ${failed} 件失敗しました。`,
    clearing: '再読み込み中…',
    clearCache: '再読み込み',
    clearCacheSuccess: 'キャッシュを消去し、設定を再読み込みしました。',
    clearCacheFailed: (status: number) => `キャッシュを消去できませんでした (HTTP ${status})。`,
    clearCacheNetworkError: 'サーバーに接続できなかったため、キャッシュを消去できませんでした。',
  },

  uploadLogs: {
    title: 'ゲストアップロード',
    summaryTitle: (succeeded: number, duplicates: number, failed: number) =>
      `ゲストアップロード: 成功 ${succeeded}・重複 ${duplicates}・失敗 ${failed}`,
    emptyDetail: 'サーバー起動以降、アップロードエラーは記録されていません。',
    recentDetail: (shown: number) =>
      `メモリ内の直近 ${shown} 件の失敗履歴を表示しています。完全なログはコンテナの stdout/stderr にも出力されます。`,
    showLog: 'エラーを表示',
    hideLog: 'エラーを非表示',
    clear: 'ログを消去',
    clearing: '消去中…',
    clearSuccess: 'アップロードログを消去しました。',
    clearFailed: (status: number) => `アップロードログを消去できませんでした (HTTP ${status})。`,
    clearNetworkError: 'サーバーに接続できなかったため、アップロードログを消去できませんでした。',
    networkError: 'ネットワーク',
    reportHeading: '最近のゲストアップロードエラー',
  },

  banner: {
    heading: '管理者診断: 0枚の写真でページを読み込みました',
    leadPath: (path: string) => `ページ ${path} はギャラリー設定で有効です`,
    leadAlbums: (count: number) => `（設定済みアルバム: ${count}件）`,
    leadEnd: 'が、Immich からアクセス可能なアルバムまたはアセットが返されませんでした。',
    checklistTitle: '考えられる原因とチェックリスト:',
    causeVisibilityTitle: 'Immich でのアルバムアクセス権:',
    causeVisibilityDetail:
      '設定したアルバムが Immich にまだ存在し、現在の API キーで読み取れるか確認してください。',
    causeCacheTitle: 'キャッシュの遅延:',
    causeCacheDetail:
      'アルバムを追加した直後や権限を変更した直後は、下の「強制再読み込み」を実行してください。',
    causeUuidTitle: 'アルバム UUID:',
    causeUuidDetail:
      'ページビルダーで、アルバム UUID が Immich のアルバム ID と一致しているか確認してください。',
    reloadFresh: '強制再読み込み (?fresh=1)',
    openPages: 'ページビルダーを開く',
    backToGallery: 'ギャラリーに戻る',
    reasonAlbumNotFound: (albumSlug: string) =>
      `アルバム「${albumSlug}」が見つからないか、Immich からアセットが返されませんでした。`,
    reasonSingleAlbumEmpty: (albumName: string) =>
      `単一アルバム「${albumName}」が見つからないか、アセットが0件です。`,
    reasonStandaloneNotFound: (slug: string) =>
      `単独アルバムスラッグ「${slug}」が公開中の Immich アルバム内に見つかりませんでした。`,
  },
};
