import { sendBotPlaybookPrompt } from '../botAutomation'

const BROWSER_PLAYBOOK_SUMMARIZE_PROMPT = `请把本会话中刚完成的浏览器任务的操作流程提炼为一条自动化记忆（playbook），并调用 browser_playbook_save 保存。要求：
- name 为简短任务名；site 填目标站点域名或 URL 模式（如 example.com、*.example.com、https://example.com/orders/*）。
- summary 说明什么时候该用这条记忆。
- params 列出每次执行会变化的输入（单号、日期、金额等），并在 steps 中用 {参数名} 占位。
- steps 按实际操作顺序写清每一步的动作与目标（按钮/字段的可见文本或语义描述）；可标建议工具（browser_navigate、browser_snapshot、browser_find、browser_click、browser_fill、browser_fill_form、browser_press、browser_wait_for、browser_extract、browser_screenshot、browser_click_xy、browser_type、browser_dialog 等）；不要写快照 ref（如 e12），下次会失效；canvas 坐标类步骤注明按截图定位。
- notes 写踩过的坑和成功后的验证方式。
保存工具每次都会新建一条，不要尝试覆盖旧条目。若本会话没有可复用的浏览器操作，简短说明原因，不要调用工具。完成后用 1-2 行汇报。`

export function requestBrowserPlaybookSummary(botId: string): void {
  sendBotPlaybookPrompt(botId, BROWSER_PLAYBOOK_SUMMARIZE_PROMPT)
}
