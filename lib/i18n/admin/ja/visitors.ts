/**
 * The sidebar's "Visitors" group: the contact form inbox, client proofing
 * links and the view counts.
 */
export const visitors = {
  kicker: '訪問者',
  refresh: '更新',

  messages: {
    title: 'メッセージ',
    unread: (n: number) => `未読 ${n}件`,
    description: (days: number) =>
      `/contact のお問い合わせフォームから送信された内容です。このサーバーに保存され、${days}日後に削除されます。`,
    formOff: 'お問い合わせフォームは無効になっているため、新しいメッセージは届きません。{link}。',
    formOffLink: '設定 → お問い合わせ・法的情報で有効化',
    noNotify: '通知先が未設定のため、新しいメッセージはここにのみ表示されます。{link}。',
    noNotifyLink: '設定 → お問い合わせ・法的情報で ntfy URL を追加',
    empty: 'メッセージはありません。',
    unreadMarker: '（未読）',
    reply: 'メールで返信',
    markUnread: '未読にする',
    delete: '削除',
    deleteTitle: (name: string) => `${name} からのメッセージを削除しますか？`,
    deleteMessage: 'サーバーから削除され、元に戻すことはできません。',
    deleteFailed: (status: number) => `削除に失敗しました (HTTP ${status})。`,
    filterLabel: 'メッセージを絞り込む',
    filterAll: (n: number) => `すべて (${n})`,
    filterUnread: (n: number) => `未読 (${n})`,
    markAllRead: 'すべて既読にする',
    markAllReadFailed: (status: number) => `すべて既読にできませんでした (HTTP ${status})。`,
    noUnread: '未読のメッセージはありません。',
    copyEmail: 'メールをコピー',
    emailCopied: 'メールアドレスをコピーしました',
    copyEmailPrompt: 'メールアドレスをコピー:',
    replySubject: 'Re: お問い合わせありがとうございます',
    replyQuote: (name: string) => `${name} さんのメッセージ:`,
  },

  proofing: {
    title: 'クライアントプルーフィング',
    description:
      'クライアントごとの専用リンクを作成します。選択は自動で保存され、送信されるとここに表示されます。',
    webhookTip:
      'ヒント: {env} を設定すると、クライアントが送信した際に通知（Discord、Slack、Gotify、n8n など）を受け取れます。',
    empty: 'クライアントリンクはまだありません。',
    states: {
      open: '受付中',
      submitted: '送信済み',
      expired: '期限切れ',
    },
    downloads: {
      none: 'ダウンロードなし',
      selection: '選択した写真を ZIP で',
      album: 'アルバム全体を ZIP で',
    },
    create: {
      title: '新規クライアントリンク',
      client: 'クライアント',
      clientPlaceholder: '田中様・佐藤様',
      album: 'アルバム',
      chooseAlbum: 'Immich アルバムを選択…',
      loadingAlbums: 'アルバムを読み込み中…',
      validUntil: '有効期限（任意）',
      downloads: 'ダウンロード',
      limit: 'ダウンロード回数上限（任意）',
      unlimited: '無制限',
      creating: '作成中…',
      submit: 'リンクを作成',
    },
    card: {
      albumMissing: 'Immich にアルバムが見つかりません',
      selected: (n: number, of: number | null) =>
        of === null ? `${n}枚選択中` : `${of}枚中 ${n}枚選択中`,
      created: (date: string) => `作成日: ${date}`,
      validUntil: (date: string) => `有効期限: ${date}`,
      downloadsUsed: (used: number, limit: number | null) =>
        limit === null ? `${used}回使用` : `${used} / ${limit}回使用`,
      submitted: (date: string) => `送信日: ${date}`,
      copied: 'コピーしました',
      copyLink: 'リンクをコピー',
      copyPrompt: 'コピー:',
      open: '開く',
      selection: '選択結果',
      lightroomTitle:
        '拡張子なしのファイル名（カンマ区切り）。Lightroom や Capture One のファイル名フィルタに貼り付けて RAW ファイルも抽出できます',
      copyLightroom: 'ファイル名をコピー (Lightroom)',
      reopen: '編集用に再オープン',
      resetDownloads: 'ダウンロード回数をリセット',
      deleteLink: 'リンクを削除',
      deleteConfirm: (client: string) =>
        `${client} 様のリンクを削除しますか？削除すると即座に無効になります。`,
      noPicks: 'まだ写真が選択されていません。',
      editSettings: '設定を編集',
      saveSettings: '設定を保存',
      savingSettings: '保存中…',
      cancelEdit: 'キャンセル',
    },
  },

  analytics: {
    title: 'アクセス解析',
    description:
      'Cookie 不使用のページ閲覧数です。このサーバーに保存され、個人情報は収集しません。',
    disabled: '{title} 新しい閲覧は記録されていません。{where}からいつでも再開できます。',
    disabledTitle: 'アクセス解析は現在無効です。',
    disabledWhere: '設定 → 一般',
    totalViews: '合計ページビュー',
    lifetime: '累計値',
    activeDays: '記録日数',
    daysRecorded: 'データ記録日',
    devices: 'デスクトップ vs モバイル',
    deviceSplit: 'デバイス比率',
    noVisitsYet: 'まだアクセスがありません',
    dailyTrend: '日別アクセス推移（過去14日間）',
    dayViews: (date: string, n: number) => `${date}: ${n}回閲覧`,
    noViews: 'まだページビューが記録されていません。ポートフォリオを表示すると計測が始まります。',
    topPages: 'よく見られているページ',
    noPages: 'まだ記録されたページはありません。',
    pageViews: (n: number) => `${n}回閲覧`,
  },
};
