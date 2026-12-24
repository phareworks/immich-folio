/** Words every area of the panel uses. An area keeps its own wording otherwise. */
export const common = {
  save: '保存',
  saving: '保存中…',
  cancel: 'キャンセル',
  close: '閉じる',
  reset: 'リセット',
  remove: '削除',
  delete: '削除',
  add: '追加',
  edit: '編集',
  confirm: '確認',
  switchOn: 'オン',
  switchOff: 'オフ',
  retry: '再試行',
  loading: '読み込み中…',
  none: 'なし',
  unknown: '不明',
  errorWith: (message: string) => `エラー: ${message}`,
  layouts: {
    masonry: { label: 'メイソンリー', desc: 'Pinterest 風の動的な段組レイアウト' },
    uniform: { label: '均等グリッド', desc: 'アスペクト比を揃えた整然としたグリッド' },
    showcase: { label: 'ショーケース', desc: '大きな注目写真と小タイルの組み合わせ' },
    filmstrip: { label: 'フィルムストリップ', desc: '横スクロールのフィルム帯タイムライン' },
    'editorial-flow': {
      label: 'エディトリアル',
      desc: 'サイズに変化をつけた雑誌風ストーリーレイアウト',
    },
    justified: {
      label: 'ジャスティファイド (実験的)',
      desc: '全幅に揃えた同じ高さの行レイアウト',
    },
    essay: {
      label: 'ストーリー',
      desc: '文章・引用・写真を一つのスクロール記事として構成',
    },
  },
};
