/** Words every area of the panel uses. An area keeps its own wording otherwise. */
export const common = {
  save: '保存',
  saving: '保存中…',
  cancel: '取消',
  close: '关闭',
  reset: '重置',
  remove: '移除',
  delete: '删除',
  add: '添加',
  edit: '编辑',
  confirm: '确认',
  switchOn: '开',
  switchOff: '关',
  retry: '重试',
  loading: '加载中…',
  none: '无',
  unknown: '未知',
  errorWith: (message: string) => `错误：${message}`,
  layouts: {
    masonry: { label: '瀑布流', desc: '类似 Pinterest 的动态错落多列布局' },
    uniform: { label: '均匀网格', desc: '统一宽高比的整齐网格' },
    showcase: { label: '橱窗展示', desc: '大图焦点与小图瓦片混合排布' },
    filmstrip: { label: '胶片条', desc: '横向滚动的胶片时间轴' },
    'editorial-flow': {
      label: '杂志流',
      desc: '照片尺寸交替变化的编辑风格布局',
    },
    justified: {
      label: '等高对齐 (实验性)',
      desc: '铺满整行的等高照片排列',
    },
    essay: {
      label: '故事布局',
      desc: '将文字、引语和照片编排为长卷式故事',
    },
  },
};
