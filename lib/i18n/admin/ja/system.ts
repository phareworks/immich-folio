/** The help page and the backup dialog. */
export const system = {
  help: {
    kicker: 'システム',
    title: 'ヘルプ',
    description: 'ボタンには出ていないポートフォリオの操作や機能。',
    viewer: '画像ビューア',
    viewerIntro:
      'ライトボックスで訪問者が使えるキーボード操作です。写真の上に常に操作バーを置かない方針のため画面には出ていませんが、訪問者は {question} または {h} で同じ一覧を表示できます。',
    notes: {
      shortcutInfo:
        'すべての EXIF グループがオフの場合、およびジャーナル記事では非表示になります。',
      shortcutFullscreen:
        'iPhone の Safari など、要素の全画面表示に非対応のブラウザでは表示されません。',
      shortcutSlideshow:
        'オフ → 3秒 → 5秒 → 10秒 → オフ の順に切り替わります。矢印キーやスワイプで停止します。',
      shortcutCopyLink:
        '表示中の写真への安定したリンクをコピーします。アルバムを並べ替えても有効です。',
      shortcutDownload:
        'ページ › アルバム詳細でオリジナルダウンロードが有効なアルバムのみ表示されます。',
      shortcutZoom:
        '設定・ページ・アルバムでズームが有効、かつ写真にフル解像度ソースがある場合のみ表示されます。',
      shortcutZoomReset: '全体表示に戻します。Esc キーもビューアを閉じる前に同じ動作をします。',
      shortcutBookVote: 'クライアントのプルーフィングセッション（/proof/<token>）内のみ有効。',
      shortcutNeedsEdit: 'クライアントのプルーフィングセッション（/proof/<token>）内のみ有効。',
      shortcutComment: 'クライアントのプルーフィングセッション（/proof/<token>）内のみ有効。',
    },
    proofingTitle: 'プルーフィング & 収集リンク',
    proofingIntro:
      '訪問者 › プルーフィングの限定リンクでは、2つの用途を選べます。リンク作成時にモードを選択してください。',
    proofingModes: {
      selectionTitle: 'フォトブック / 選択',
      selectionDesc:
        '既存アルバムをクライアント確認やフォトブック共同選別に共有できます。各レビュアーが個別に投票し、一致候補の比較、レタッチ指定、メモ、Lightroom / JSON エクスポートが行えます。',
      collectTitle: 'イベント / ゲスト投稿',
      collectDesc:
        '1つの共有 Immich アルバムを旅行・結婚式・パーティー向けのシンプルな集合アルバムにできます。ゲストは名前を入れて写真・動画を投稿し、地域や投稿者ごとに閲覧・原本ダウンロードできます。',
    },
    proofingSetupTitle: 'ゲストアップロードの設定手順',
    proofingSetupSteps: [
      'Immich で対象アルバムの共有リンクを作成し、「アップロードを許可」を有効にします。',
      'Immich Folio の設定 › 一般でゲストアップロードを有効にします（または PROOFING_ALLOW_GUEST_UPLOADS=true を設定）。',
      '訪問者 › プルーフィングで「イベント / ゲスト投稿」を選ぶと、対応アルバムがワンクリック候補に表示されます。リンクまたは直接投稿用の ?upload=1 リンクを共有します。',
    ],
    diagnostics: '診断',
    diagnosticsIntro:
      'プロキシ段数の誤り、削除済みアルバム ID、平文パスワード、Immich で未共有のアルバムなど、気づきにくい問題を確認できます。サイドバーの {tab} から開けます。メニュー下部のステータスバッジでも確認が必要な項目の有無をすぐに把握できます。',
    diagnosticsTab: '診断',
  },

  backups: {
    title: 'バックアップ履歴と復元',
    subtitle:
      'ページ、設定、プロフィール、ジャーナル、コンテンツページの以前の状態を復元できます（削除済みの記事やページも含む）。',
    tabs: {
      gallery: 'ギャラリー',
      settings: '設定',
      about: 'プロフィール',
      privacy: 'プライバシー',
      journal: 'ジャーナル',
      pages: 'コンテンツページ',
    },
    files: {
      gallery: 'gallery.yaml',
      settings: 'settings.yaml',
      about: 'about.md',
      privacy: 'privacy.md',
      journal: 'ジャーナル記事',
      pages: 'コンテンツページ',
    },
    tabLabel: (label: string, n: number) => `${label} (${n})`,
    restoreFailed: 'バックアップの復元に失敗しました',
    restoreError: 'バックアップの復元中にエラーが発生しました',
    restoredPage: (slug: string) => `ページ「${slug}」を復元しました。`,
    restoredEntry: (slug: string) => `ジャーナル記事「${slug}」を復元しました。`,
    restored: (file: string) => `バックアップを復元しました (${file})`,
    confirmTitle: '復元の確認',
    confirmBody:
      '{file} を復元しますか？復元前に現在の状態の安全スナップショットが自動で作成されます。',
    restoring: '復元中...',
    restoreNow: 'はい、今すぐ復元する',
    loading: 'バックアップを読み込み中...',
    empty: (what: string) => `${what}のバックアップはまだありません`,
    deleted: '削除済み項目',
    deletedTitle: '項目が削除された際に作成されたスナップショット',
    preRestore: '復元前スナップショット',
    preRestoreTitle: '復元直前に作成された安全スナップショット',
    restore: '復元',
    hideOlder: '古いバックアップを隠す',
    showOlder: (n: number) => `古いバックアップ ${n}件を表示`,
  },
};
