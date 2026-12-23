/**
 * Shared pickers, order editor, sortable grips, block type badges and DnD
 * screen reader announcements.
 */
export const pickers = {
  albumPicker: {
    title: 'アルバムを選択',
    searchPlaceholder: 'アルバム名または UUID で検索...',
    empty: 'アルバムが見つかりません。Immich の接続と権限を確認してください。',
    photoCount: (count: number) => `${count}枚の写真`,
    notShared: 'Immich で未共有',
    inUse: '使用中',
    select: '選択',
    multiTitle: 'アルバムを複数選択',
    pickAlbums: 'アルバムを選ぶ',
    selectedCount: (count: number) => `${count}件選択中`,
    clear: 'クリア',
    addAlbums: (count: number) => `${count}件のアルバムを追加`,
    selectedBadge: '選択中',
    pinned: 'ピン留め',
  },

  assetPicker: {
    defaultTitle: '写真を選択',
    tabs: {
      albums: 'アルバム',
      thisAlbum: 'このアルバム',
      favorites: 'お気に入り',
      allPhotos: 'すべての写真',
    },
    filterAlbumPlaceholder: 'ファイル名でこのアルバムを絞り込み…',
    searchPlaceholder: 'ファイル名・説明・日付 (2024-05) で検索…',
    searchLabel: '写真を検索',
    gridLabel: '写真一覧',
    noMatch: (query: string) => `「${query}」に一致する写真はありません。`,
    noFavorites:
      'お気に入りの写真が見つかりません。先に Immich で星を付けるか、「すべての写真」に切り替えてください。',
    noPhotos: '写真が見つかりません。',
    tileLabel: (fileName: string, date: string, used: boolean) =>
      `${fileName}、${date}${used ? '（使用中）' : ''}`,
    pickAtLeast: (min: number) => `${min}枚以上の写真を選んでください`,
    pickUpTo: (max: number) => `最大${max}枚の写真を選んでください`,
    pickPhotos: '写真を選ぶ',
    selectedCount: (count: number, max: number | null, missing: number | null) =>
      `${count}${max !== null ? ` / ${max}` : ''}枚選択中${
        missing !== null ? ` — あと${missing}枚以上選択してください` : ''
      }`,
    clear: 'クリア',
    addPhotos: (count: number) => `${count}枚の写真を追加`,
    uuidPlaceholder: 'またはアセット UUID を直接貼り付け...',
    uuidLabel: 'アセット UUID',
    invalidUuid: '無効な UUID 形式です',
    smartSearchToggle: 'スマート',
    smartSearchHint: 'Immich CLIP AI でシーンから検索（例: 「海の夕日」）',
    smartSearchPlaceholder: 'シーンを入力（例: 「海辺の夕日」「雪の中の犬」）…',
    smartSearchFallback:
      'スマート検索を利用できなかったため、ファイル名・説明の一致結果を表示しています。',
  },

  orderEditor: {
    title: (albumName: string) => `写真の並び順 — ${albumName}`,
    dropped: (count: number) =>
      `固定されていた${count}枚の写真はもうこのアルバムにありません。保存すると並び順から削除されます。`,
    pinned: (count: number) => `固定済み (${count})`,
    unpinAll: 'すべて解除',
    nothingPinned:
      'まだ固定されていません。アルバムは Immich の並び順で表示されます。先頭に置きたい写真を固定してください。',
    following: (count: number) => `自動で続く写真 (${count})`,
    pinAll: 'すべて固定',
    followingHint:
      'これらの写真は固定済みの写真の後に Immich の順で続きます。クリックすると固定できます。',
    unpinTitle: '固定を解除して自動順に任せる',
    unpin: (fileName: string) => `${fileName} の固定を解除`,
    pin: (fileName: string) => `${fileName} を固定`,
    apply: '並び順を適用',
  },

  sortable: {
    dragToReorder: 'ドラッグして並べ替え',
  },

  badges: {
    paragraph: 'テキスト',
    heading: '見出し',
    quote: '引用',
    photo: '写真',
    photoPair: '2枚ペア',
    photoGrid: '写真グリッド',
    facts: '概要',
    map: 'マップ',
    album: 'アルバム',
  },

  dnd: {
    pickedUp: (item: string) => `${item} をつかみました。`,
    over: (item: string, target: string) => `${item} を ${target} の位置に移動中です。`,
    notOver: (item: string) => `${item} がリストの外に出ました。`,
    dropped: (item: string, target: string) => `${item} を ${target} の位置に配置しました。`,
    droppedOutside: (item: string) => `${item} を配置しました。`,
    cancelled: (item: string) => `${item} の移動をキャンセルしました。`,
  },
};
