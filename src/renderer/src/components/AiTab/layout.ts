// AiTab 宽度体系:消息内容列宽由 .ai-tab 根上的 --ai-content-w 决定(px);
// 该值 = 面板宽 - 2×左右留白 - 16,留白按面板宽等比(默认 10%),可由输入区两侧拖拽微调;
// 面板变窄时等比留白会挤占内容列,故留白受 CONTENT_MIN_W 封顶:内容列保住最小宽度,留白收到 SIDE_GAP_MIN_PX
// 外壳组件(输入区/权限卡/todo/队列条,含 px-2)比内容列宽 32px
export const CONTENT_MAX_W = 'max-w-[var(--ai-content-w,680px)]'
export const PANEL_MAX_W = 'max-w-[calc(var(--ai-content-w,680px)_+_32px)]'
export const SIDE_GAP_RATIO_DEFAULT = 0.1
export const SIDE_GAP_RATIO_MIN = 0.01
export const SIDE_GAP_RATIO_MAX = 0.45
export const SIDE_GAP_MIN_PX = 8
export const CONTENT_MIN_W = 560
export const CONTENT_W_FALLBACK = 680

// 会话流统一纵向节奏：消息内块间距(think 胶囊/正文/工具卡) / 消息之间 / 列表项之间 共用一份,
// 否则 think↔tool 与 tool↔think 用的是两个不同数值,同一列里肉眼可见不等
export const MSG_GAP = 'space-y-2'

