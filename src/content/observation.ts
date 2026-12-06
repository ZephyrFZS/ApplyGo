import type { PageObservation } from '../shared/ai';
import type { SectionKind } from '../shared/types';
import { collapseWhitespace, normalizeLabel } from '../shared/normalize';

/** Read label-like nodes only; never input.value or whole form/resume text. User previews all outgoing text. */
function labelText(node:Element):string {
  const clone=node.cloneNode(true) as Element;
  clone.querySelectorAll('input,textarea,select,button,[contenteditable],[role="option"],.el-select__tags,.atsx-select-selection-selected-value,[data-select-display],.verify-tip-no-data').forEach(child=>child.remove());
  return collapseWhitespace(clone.textContent??'').slice(0,120);
}
export function observeField(element:Element,label:string,section:SectionKind,sectionHeading:string|null):PageObservation {
  const labels=new Set<string>([label.slice(0,120)]),headings=new Set<string>();
  if(sectionHeading)headings.add(sectionHeading.slice(0,120));
  let node:Element|null=element;
  for(let depth=0;node&&depth<5;depth++,node=node.parentElement){
    if(node.matches('body,html,main,form'))break;
    for(const sibling of [...node.parentElement?.children??[]].slice(0,16)) {
      if(sibling===node || sibling.querySelector('input,textarea,select,[role="combobox"]'))continue;
      if(sibling.matches('label,.subtitle,.form-item__text,.atsx-form-item-label,.ud-formily-item-label,[class*="field-label"],[class*="fieldLabel"]')) {
        const text=labelText(sibling);if(text)labels.add(text);
      }
    }
    if(headings.size===0){
      const heading=node.querySelector(':scope > legend,:scope > h1,:scope > h2,:scope > h3,:scope > [role="heading"],:scope > .send_title,:scope > [class*="section-title"],:scope > [class*="record-title"]');
      const text=heading?labelText(heading):'';if(text)headings.add(text);
    }
  }
  const context=[...labels,...headings].join(' ');
  const thirdParty=/(证明人|推荐人|紧急联系|家属|亲属|父亲|母亲|担保人)/.test(context);
  const explicit=/^(本人)?(姓名|中文姓名|手机号码|手机号|手机|电子邮箱|邮箱|电子邮件)$/.test(normalizeLabel(label));
  const owner=thirdParty?'third-party':section==='personal'||explicit?'applicant':'unknown';
  return {labelCandidates:[...labels].slice(0,8),headingCandidates:[...headings].slice(0,6),owner,inputType:element.getAttribute('type')?.slice(0,30)??null,autocomplete:element.getAttribute('autocomplete')?.slice(0,80)??null,placeholder:element.getAttribute('placeholder')?.slice(0,120)??null};
}
