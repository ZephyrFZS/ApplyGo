import {test,expect} from '@playwright/test';
import {mkdtempSync} from 'node:fs';import path from 'node:path';import {tmpdir} from 'node:os';
import {createProfileDraft} from '../../src/shared/profile-draft';
import {launchExtension,appUrl,callBackground,getState} from './helpers';
test('当前履历删除入口可见，版本删除可取消、替换并撤销，整份删除可恢复',async()=>{
 const f=await launchExtension(mkdtempSync(path.join(tmpdir(),'applygo-active-delete-')),false);
 try{const page=await f.context.newPage();await page.goto(appUrl(f.extensionId));const data=createProfileDraft();data.personal.fullName='虚构删除验收';
 await callBackground(page,'CREATE_PROFILE',{name:'删除验收履历',data,expectedRevision:0});const first=(await getState(page)).profiles[0]!;
 await callBackground(page,'SAVE_PROFILE',{profileId:first.profileId,name:first.name,data:{...first.data,selfIntroduction:'第二版本'},expectedRevision:(await getState(page)).revision});await page.reload();
 const card=page.locator('#active-profile-card');await expect(card.getByRole('button',{name:'删除履历',exact:true})).toBeVisible();
 await card.locator('.profile-history > summary').click();const current=(await getState(page)).activeProfileVersionId!;const remove=card.locator(`[data-version-id="${current}"] [data-action="delete-version"]`);
 await remove.click();await page.locator('#dialog-cancel').click();expect((await getState(page)).profiles).toHaveLength(2);
 await remove.click();await page.locator('#delete-replacement').selectOption(first.profileVersionId);await page.locator('#dialog-confirm').click();await expect.poll(async()=>(await getState(page)).activeProfileVersionId).toBe(first.profileVersionId);expect((await getState(page)).profiles).toHaveLength(1);
 await page.locator('#btn-undo-profile-delete').click();await expect.poll(async()=>(await getState(page)).profiles.length).toBe(2);
 await card.getByRole('button',{name:'删除履历',exact:true}).click();await expect(page.locator('#action-dialog')).toContainText('2 个版本');await page.locator('#dialog-confirm').click();await expect.poll(async()=>(await getState(page)).profiles.length).toBe(0);
 await page.locator('#btn-undo-profile-delete').click();await expect.poll(async()=>(await getState(page)).profiles.length).toBe(2);
 }finally{await f.context.close()}
});
