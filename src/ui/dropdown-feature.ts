import type { DropdownFeature } from '../shared/dropdown-feature';
import { el, on, send, toast, describeError } from './common';

export async function renderDropdownFeature(host: HTMLElement): Promise<void> {
  let current = await send<DropdownFeature>('GET_DROPDOWN_FEATURE', {});
  const input = el('input', { type: 'checkbox', id: 'generic-dropdown-feature' });
  input.checked = current.enabled;
  const card = el('section', { class: 'card' }, [
    el('h3', { text: '填写兼容性试验' }),
    el('label', {}, [input, el('span', { text: '启用通用控件增强' })]),
    el('p', { class: 'hint', text: '默认关闭。支持部分搜索下拉、多选和日期输入。关闭后停止增强操作，已写入的网页内容仍需核对。' }),
  ]);
  on(input, 'change', () => {
    input.disabled = true;
    void send<DropdownFeature>('SET_DROPDOWN_FEATURE', { enabled: input.checked })
      .then(value => { current = value; input.checked = value.enabled; toast(value.enabled ? '已开启，下次填写生效' : '已停用通用下拉增强'); })
      .catch(error => { input.checked = current.enabled; toast(describeError(error), 'error'); })
      .finally(() => { input.disabled = false; });
  });
  host.append(card);
}
