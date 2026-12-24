/**
 * Shared pickers, order editor, sortable grips, block type badges and DnD
 * screen reader announcements.
 */
export const pickers = {
  albumPicker: {
    title: '选择相册',
    searchPlaceholder: '按名称或 UUID 搜索相册...',
    empty: '未找到相册，请检查 Immich 连接和权限。',
    photoCount: (count: number) => `${count} 张照片`,
    notShared: '未在 Immich 中共享',
    inUse: '使用中',
    select: '选择',
    multiTitle: '选择多个相册',
    pickAlbums: '选择相册',
    selectedCount: (count: number) => `已选 ${count} 个`,
    clear: '清空',
    addAlbums: (count: number) => `添加 ${count} 个相册`,
    selectedBadge: '已选',
    pinned: '已置顶',
  },

  assetPicker: {
    defaultTitle: '选择照片',
    tabs: {
      albums: '相册',
      thisAlbum: '当前相册',
      favorites: '收藏',
      allPhotos: '全部照片',
    },
    filterAlbumPlaceholder: '按文件名筛选当前相册…',
    searchPlaceholder: '搜索文件名、描述或日期 (2024-05)…',
    searchLabel: '搜索照片',
    gridLabel: '照片列表',
    noMatch: (query: string) => `未找到匹配“${query}”的照片。`,
    noFavorites: '未找到收藏照片。请先在 Immich 中标记星标，或切换至“全部照片”。',
    noPhotos: '未找到照片。',
    tileLabel: (fileName: string, date: string, used: boolean) =>
      `${fileName}，${date}${used ? '（已使用）' : ''}`,
    pickAtLeast: (min: number) => `至少选择 ${min} 张照片`,
    pickUpTo: (max: number) => `最多选择 ${max} 张照片`,
    pickPhotos: '选择照片',
    selectedCount: (count: number, max: number | null, missing: number | null) =>
      `已选 ${count}${max !== null ? ` / ${max}` : ''} 张${
        missing !== null ? ` — 至少还需选择 ${missing} 张` : ''
      }`,
    clear: '清空',
    addPhotos: (count: number) => `添加 ${count} 张照片`,
    uuidPlaceholder: '或直接粘贴资源 UUID...',
    uuidLabel: '资源 UUID',
    invalidUuid: '无效的 UUID 格式',
    smartSearchToggle: '智能',
    smartSearchHint: '使用 Immich CLIP AI 按画面语义搜索（如“海上日落”）',
    smartSearchPlaceholder: '描述画面（如“海滩日落”、“雪地里的狗”）…',
    smartSearchFallback: '智能搜索暂不可用，已改为按文件名和描述匹配。',
  },

  orderEditor: {
    title: (albumName: string) => `照片顺序 — ${albumName}`,
    dropped: (count: number) => `有 ${count} 张置顶照片已不在此相册中，保存时将从排序中移除。`,
    pinned: (count: number) => `已置顶 (${count})`,
    unpinAll: '全部取消置顶',
    nothingPinned: '尚未置顶——相册将按 Immich 默认顺序显示。可置顶希望排在开头的照片。',
    following: (count: number) => `自动跟随 (${count})`,
    pinAll: '全部置顶',
    followingHint: '这些照片将在置顶照片之后按 Immich 顺序排列。点击即可置顶。',
    unpinTitle: '取消置顶——恢复自动排序',
    unpin: (fileName: string) => `取消置顶 ${fileName}`,
    pin: (fileName: string) => `置顶 ${fileName}`,
    apply: '应用顺序',
  },

  sortable: {
    dragToReorder: '拖动以重新排序',
  },

  badges: {
    paragraph: '文本',
    heading: '标题',
    quote: '引语',
    photo: '照片',
    photoPair: '双图配对',
    photoGrid: '照片网格',
    facts: '概况',
    map: '地图',
    album: '相册',
  },

  dnd: {
    pickedUp: (item: string) => `已选中 ${item}。`,
    over: (item: string, target: string) => `${item} 正位于 ${target} 的位置。`,
    notOver: (item: string) => `${item} 已移出列表。`,
    dropped: (item: string, target: string) => `已将 ${item} 放置在 ${target} 的位置。`,
    droppedOutside: (item: string) => `已放下 ${item}。`,
    cancelled: (item: string) => `已取消移动 ${item}。`,
  },
};
