/**
 * Config doctor findings (`lib/admin/doctor.ts`, `app/api/admin/doctor/route.ts`).
 * This file must stay import-free for `npm run doctor` (#521).
 */
export const doctor = {
  authSecret: {
    missingTitle: 'AUTH_SECRET が設定されていません',
    missingDetail:
      'アセットトークンとすべての認証 Cookie は再起動のたびに再生成されるシークレットで署名されるため、再起動するとリンクやログインが無効になります。AUTH_SECRET に長いランダムな文字列を設定してください。',
    shortTitle: (length: number) => `AUTH_SECRET が ${length}文字しかありません`,
    shortDetail: (min: number) =>
      `少なくとも ${min}文字のランダムな文字列を使用してください。これはすべてのアセットトークンと認証 Cookie の鍵です。`,
    okTitle: 'AUTH_SECRET は設定済みです',
    okDetail: (length: number) => `${length}文字。`,
  },

  proxyHops: {
    noProxyTitle: 'リバースプロキシは検出されませんでした',
    noProxyInconclusiveDetail:
      'X-Forwarded-For のエントリは Next が直接リクエストに対して付与したもののみで、TRUSTED_PROXY_HOPS=0 と一致しています。',
    noProxyDetail:
      'このリクエストには X-Forwarded-For が含まれておらず、TRUSTED_PROXY_HOPS=0 と一致しています。',
    notSeenTitle: (configured: number) =>
      `TRUSTED_PROXY_HOPS は ${configured} ですが、このリクエストではプロキシが検出されませんでした`,
    notSeenDetail:
      '公開トラフィックはプロキシ経由で、管理画面にだけ直接アクセスしている場合は問題ありません。そうでなければ値が高すぎ、すべての訪問者が同じレート制限バケットを共有します。',
    unsetTitle: (seen: number) =>
      `${seen}段のプロキシチェーンが検出されましたが、TRUSTED_PROXY_HOPS は 0 です`,
    unsetDetail: (seen: number) =>
      'クライアント IP が偽装可能なヘッダーから読まれているため、レート制限を回避される恐れがあります。' +
      `TRUSTED_PROXY_HOPS を ${seen} に設定してください（nginx / Traefik / Caddy 単体なら 1）。`,
    tooHighTitle: (configured: number, seen: number) =>
      `TRUSTED_PROXY_HOPS は ${configured} ですが、検出されたプロキシホップは ${seen} のみです`,
    tooHighDetail: (seen: number) =>
      `参照位置がチェーンの先頭より前になっており、クライアント IP が不安定なフォールバックになっています。このリクエストでは ${seen} が適切です。`,
    tooLowTitle: (configured: number, seen: number) =>
      `TRUSTED_PROXY_HOPS は ${configured} ですが、${seen}段のプロキシチェーンが検出されました`,
    tooLowDetail: (seen: number) =>
      '実際のクライアントではなくプロキシチェーン内の IP を参照しているため、同一ホップ配下の訪問者がレート制限バケットを共有します。' +
      `このリクエストでは ${seen} が適切です。`,
    okTitle: (configured: number) =>
      `TRUSTED_PROXY_HOPS=${configured} は検出されたチェーンと一致しています`,
    okDetail: (seen: number) =>
      `このリクエストの X-Forwarded-For には ${seen}件のエントリがありました。`,
  },

  cdn: {
    passwordTitle: 'CDN_URL が設定されていますが、写真はこのサーバーから配信されています',
    passwordDetail:
      'サイトがパスワード保護されているため、キャッシュを誰でも取得できる CDN モードは無効のままです。サイトパスワードを外すか CDN_URL を解除してください。',
    noHopsTitle: 'CDN モードは有効ですが、TRUSTED_PROXY_HOPS が 0 です',
    noHopsDetail: (cdnUrl: string) =>
      `写真は ${cdnUrl} 経由で配信されています。TRUSTED_PROXY_HOPS が未設定だと、レート制限が訪問者ではなく CDN エッジをカウントします。CDN を含めた前段プロキシ数を設定してください。`,
    okTitle: 'CDN モードは有効です',
    okDetail: (cdnUrl: string) => `写真と動画は ${cdnUrl} 経由で配信されています。`,
  },

  adminProxyAuth: {
    invalidHeaderTitle: 'ADMIN_AUTH_HEADER が無効なため無視されます',
    invalidHeaderDetail:
      'Remote-User のような専用の識別ヘッダーを使い、名前には英字、数字、ハイフンのみを使用してください。修正されるまでリバースプロキシによる管理認証は無効のままです。',
    noHopsTitle: 'ADMIN_AUTH_HEADER が設定されていますが、TRUSTED_PROXY_HOPS が 0 です',
    noHopsDetail: (header: string) =>
      `直接接続によるなりすましを防ぐため、TRUSTED_PROXY_HOPS が 0 の間は ${header} を用いた管理認証は無効のままです。TRUSTED_PROXY_HOPS に前段プロキシの数を設定してください。`,
    okTitle: (header: string) => `リバースプロキシ管理認証は有効です (${header})`,
    okDetail:
      '空でないヘッダー値を持つリクエストはログイン済みの管理者として扱われます。リバースプロキシでクライアント送信分の同名ヘッダーを削除してください。',
  },

  albumIds: {
    noneTitle: 'アルバムが設定されていません',
    noneDetail:
      'gallery.yaml にアルバムが登録されていないため、ギャラリーに表示する内容がありません。',
    missingTitle: (missing: number, total: number) =>
      `${total}件中 ${missing}件のアルバム ID が Immich に存在しません`,
    missingDetail: (ids: string) =>
      `該当ページはエラーなしで空表示になります。gallery.yaml を確認してください: ${ids}`,
    okTitle: (total: number) => `全 ${total}件のアルバム ID を確認しました`,
    okDetail: 'gallery.yaml のすべてのアルバムが Immich に存在します。',
  },

  albumsShared: {
    okTitle: '公開中のすべてのアルバムは Immich で共有済みです',
    okDetail: 'Immich 側で非公開のまま公開されているアルバムはありません。',
    warnTitle: (n: number) => `公開中の ${n}件のアルバムが Immich で共有されていません`,
    warnDetail: (names: string) =>
      'gallery.yaml の許可リストが優先されるため、訪問者にはそのまま表示されます。' +
      `意図しない公開でないか確認してください: ${names}`,
  },

  downloadMetadata: {
    okTitle: 'ダウンロードファイルから GPS 情報が削除されています',
    okDetail: (albums: number) =>
      `ダウンロード可能な ${albums}件のアルバムのオリジナルはすべて JPEG / HEIC / AVIF / MP4 / MOV であり、位置情報を除去して配信されます。`,
    warnTitle: (files: number) =>
      `ダウンロード可能な ${files}件のオリジナルがすべてのメタデータを保持します`,
    warnDetail: (located: number, albums: string) =>
      'RAW、DNG、PNG、TIFF、WebP、および MP4/MOV 以外の動画は GPS 座標を含めそのまま配信されます' +
      `${located ? `（うち ${located}件に Immich の位置情報あり）` : ''}。` +
      `位置情報を非公開にしたい場合はダウンロードを無効にするかファイルを削除してください: ${albums}`,
  },

  zoomRenditions: {
    okTitle: 'Immich にズーム用フルサイズプレビューがあります',
    okDetail: (photos: number) =>
      `ズーム対象アルバムの HEIC / RAW 等 ${photos}枚の写真は、位置情報を除去した Immich のフルサイズレンディションでズーム表示されます。`,
    missingTitle: (photos: number) =>
      `${photos}枚の写真はズームできません（Immich にフルサイズプレビューがありません）`,
    missingDetail: (albums: string) =>
      'HEIC や RAW などブラウザで直接表示できない形式は Immich のフルサイズプレビューを使用しますが、まだ生成されていません（1枚をサンプル確認）。' +
      'Immich の Administration › Settings › Image Settings › Full-size image (JPEG) を有効にし、Generate Thumbnails ジョブを実行してください。アルバム: ' +
      albums,
    formatTitle: (photos: number) =>
      `${photos}枚の写真はズームできません（Immich のフルサイズ形式が JPEG ではありません）`,
    formatDetail: (contentType: string, albums: string) =>
      `Immich のフルサイズプレビュー形式は ${contentType || '不明な形式'} です。` +
      'ズーム機能は位置情報除去のため JPEG のみ対応しています（WebP は未対応）。' +
      'Administration › Settings › Image Settings › Full-size image › Format を JPEG に変更し、Generate Thumbnails ジョブを実行してください。アルバム: ' +
      albums,
  },

  albumSlugs: {
    contextStandalone: 'gallery.yaml のアルバム',
    contextSubpage: (name: string) => `ページ「${name}」`,
    collision: (context: string, names: string[], slug: string) =>
      `${context}: 「${names.join('」と「')}」が同じ /${slug} に解決されます`,
    errorTitle: (n: number) => `${n}件のアルバムスラッグ衝突が見つかりました`,
    errorDetail: (collisions: string) =>
      `衝突した2件目以降のアルバムは自身の URL でアクセスできず、設定も先のアルバムから参照されます。${collisions}`,
    okTitle: 'アルバムスラッグの衝突はありません',
    okDetail: '同じ URL プレフィックス配下のすべてのアルバムが固有のスラッグを持っています。',
  },

  passwords: {
    labelSite: 'サイトパスワード',
    labelSubpage: (slug: string) => `ページ ${slug}`,
    labelAlbum: (slug: string) => `アルバム ${slug}`,
    labelJournal: (slug: string) => `ジャーナル ${slug}`,
    bcryptTitle: (n: number) => `${n}件のパスワードが旧形式 bcrypt のままです`,
    bcryptDetail: (labels: string) =>
      'bcrypt サポートは削除されたため、これらのパスワードでは解除できません。一度平文に置き換えてログインし、ログに出力された scrypt: ハッシュを貼り付けてください: ' +
      labels,
    plaintextTitle: (n: number) => `${n}件のパスワードが平文で保存されています`,
    plaintextDetail: (labels: string) =>
      'ファイルを読める人なら誰でもパスワードを確認できます。管理画面で一度保存するとハッシュ化されます。手編集ファイルの場合は一度ログインしてサーバーログの scrypt: ハッシュを使用してください: ' +
      labels,
    noneTitle: 'パスワードは設定されていません',
    noneDetail: 'このサイトにパスワード保護された項目はありません。',
    okTitle: (n: number) => `全 ${n}件のパスワードがハッシュ化済みです`,
    okDetail: 'すべてのパスワードが scrypt: ハッシュで保存されています。',
  },

  legal: {
    fieldName: '氏名・屋号',
    fieldAddress: '住所（番地）',
    fieldZipCity: '郵便番号・市区町村',
    missing: (fields: string) => `未入力: ${fields}。`,
    noEmail: 'メールアドレスが未設定です。§ 5 DDG では必須です。',
    badContactUrl: 'お問い合わせフォーム URL が http(s):// で始まらないため無視されています。',
    emailOnly:
      '連絡手段がメールのみです。電話番号・お問い合わせフォーム URL を追加するか、内蔵のお問い合わせフォームを有効にしてください。',
    gapsTitle: (n: number) => `法的表記 (Impressum) に ${n}件の不足があります`,
    okTitle: '法的表記 (Impressum) は揃っています',
    okDetail: '氏名・住所・メールおよび第2の連絡手段が設定されています。',
  },

  contact: {
    noNotifyTitle: 'お問い合わせフォームの通知先が設定されていません',
    noNotifyDetail:
      '新しいメッセージは管理画面の「メッセージ」にのみ表示されます。通知を受けるには ntfy URL を設定してください。',
    badUrlTitle: 'お問い合わせ通知 URL が無視されています',
    badUrlDetail: 'http(s):// で始まらないため通知は送信されません。',
    okTitle: 'お問い合わせフォームの通知が有効です',
    okDetail: '新しいメッセージが届くたびに通知が送信されます。',
  },

  settingValues: {
    labels: {
      url: 'サイト URL',
      themeAccent: 'アクセントカラー',
      themeRadius: '角丸の半径',
      gridColumns: 'グリッド列数',
      gridGap: 'グリッド間隔',
      retentionDays: 'メッセージ保持日数',
      navLinks: 'ヘッダーリンク',
    },
    okTitle: '設定値はすべて正しく適用されています',
    okDetail:
      'settings.yaml のサイト URL、テーマ、グリッド、メッセージ保持日数、ヘッダーリンクはすべて有効です。',
    oneIgnoredTitle: (name: string) => `${name} の設定が無視されています`,
    manyIgnoredTitle: (n: number) => `${n}件の設定が無視されています`,
    ignoredDetail: (names: string) =>
      `settings.yaml に使用できない値が含まれています: ${names}。代わりにデフォルト値または最も近い許可値が使われています。各設定画面で許容値を確認してください。`,
  },

  privacy: {
    okTitle: 'プライバシーポリシーは公開済みです',
    okDetail: '/privacy で表示され、フッターにリンクされています。',
    missingTitle: 'プライバシーポリシーがありません',
    switchedOffDetail:
      '本文は存在しますが、プライバシーページが無効になっているため /privacy は 404 を返します。',
    noTextDetail:
      '法的表記 (Impressum) は有効ですが、/privacy に本文がありません。設定 → お問い合わせ・法的情報で処理内容の一覧を下書きに利用できます。',
  },

  writable: {
    errorTitle: (n: number) => `${n}件のコンテンツパスに書き込みできません`,
    errorDetail: (paths: string) =>
      `管理画面からの保存やバックアップが失敗します。マウントボリュームの所有権を確認してください: ${paths}`,
    okTitle: 'content/ は書き込み可能です',
    okDetail: '設定・ジャーナル・バックアップを保存できます。',
  },

  immichApi: {
    notConfiguredTitle: 'Immich URL または API キーが未設定です',
    notConfiguredDetail:
      'IMMICH_API_URL と IMMICH_API_KEY を設定するか、/install のセットアップウィザードを実行してください。',
    failedTitle: (failed: number, total: number) =>
      `Immich 呼び出し ${total}件中 ${failed}件が失敗しました`,
    failedDetail: (endpoints: string) =>
      `IMMICH_API_URL と API キーを確認してください。失敗したエンドポイント: ${endpoints}`,
    okTitle: 'Immich は Folio のすべての呼び出しに応答しています',
  },

  immichVersion: {
    okTitle: (version: string) => `Immich v${version} に接続しています`,
    okDetail: 'サポート対象の Immich バージョン（3.0 以降）です。',
    unsupportedTitle: (version: string) => `Immich v${version} はサポート対象外です`,
    unsupportedDetail:
      'Immich Folio には Immich 3.0 以降が必要です。古いサーバーではアルバムの写真が表示されず、地図も空のままになります。',
  },

  previewFormat: {
    jxlTitle: 'Immich が JPEG XL プレビューを配信しています',
    jxlDetail:
      'JPEG XL プレビューは JXL 非対応ブラウザーでは表示されず、写真単体の SNS 共有カードもテキストのみにフォールバックします。' +
      'Immich の Administration › Settings › Image Settings › Preview image › Format を JPEG（Immich 4.0+ でも Ultra HDR プレビューを生成します）に設定し、サムネイルを再生成してください。',
  },

  contentPages: {
    takenTitle: (n: number) => `${n}件のコンテンツページでスラッグが重複しています`,
    takenDetail: (reasons: string, missing: string) =>
      reasons +
      ' 訪問者がアクセスできるよう「ページ」でスラッグを変更してください。' +
      (missing ? ` メニューには見つからないページも登録されています: ${missing}。` : ''),
    missingTitle: (n: number) => `メニューに存在しないページが ${n}件登録されています`,
    missingDetail: (list: string) =>
      `gallery.yaml が ${list} を参照していますが、content/pages/ に該当ファイルがありません。メニューからはスキップされます。参照を削除するかページを作成してください。`,
    okTitle: (n: number) => `コンテンツページ ${n}件、すべてのスラッグが有効です`,
    okDetail: (inMenu: number) => `うち ${inMenu}件がメニューに表示されています。`,
  },
};
