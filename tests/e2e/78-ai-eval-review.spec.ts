import { test, expect } from '@playwright/test';
import { createSeed } from '../../scripts/ai-eval/seed';
import { reviewPage } from '../../scripts/ai-eval/review-page';
import { applyReviews, gold } from '../../scripts/ai-eval/core';

test('offline review requires explicit human declaration, exports only chosen edits, and round-trips safely',async({page})=>{
 const data=createSeed();data.samples[0]!.descriptor.label='</script><img src=x onerror=alert(1)>';
 let network=0;await page.route('**/*',route=>{network++;return route.abort();});
 await page.setContent(reviewPage(data,'development'));await expect(page.locator('article')).toHaveCount(16);
 await expect(page.locator('article').first().locator('.context')).toContainText('所在分区：基础信息');
 await expect(page.locator('article').first().locator('.candidate')).toContainText('基础信息 / 姓名');
 await expect(page.locator('article').first().locator('pre')).not.toBeVisible();
 await expect(page.locator('article').first().locator('h2')).toContainText('</script><img');expect(await page.locator('img').count()).toBe(0);
 await page.locator('#export').click();await expect(page.locator('#status')).toContainText('审核者');
 await page.locator('#reviewer').fill('fixture-reviewer-not-real');await page.locator('#human').check();
 const row=page.locator('article').first(),selects=row.locator('select');
 await selects.nth(0).selectOption('approve');await selects.nth(1).selectOption('match');await selects.nth(2).selectOption('personal.fullName');await selects.nth(3).selectOption('suggest');
 await row.locator('textarea').fill('Synthetic browser fixture only, not an actual human review.');await row.locator('input[type=checkbox]').check();
 const download=page.waitForEvent('download');await page.locator('#export').click();const file=await download,stream=await file.createReadStream();
 const chunks=[];for await(const chunk of stream!)chunks.push(chunk);const reviews=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 expect(reviews.entries).toHaveLength(1);const after=applyReviews(data,reviews);expect(gold(after.samples[0]!).status).toBe('approved');expect(after.samples[1]!.reviews).toHaveLength(0);expect(network).toBe(0);
});
test('holdout review contains neither candidate answers nor other reviewers labels',async({page})=>{
 await page.setContent(reviewPage(createSeed(),'holdout'));await expect(page.locator('article')).toHaveCount(8);
 await expect(page.locator('body')).not.toContainText('待审核候选');expect(await page.locator('select').nth(1).inputValue()).toBe('');
});

test('targeted human review shows sensitive source without granting automatic handling',async({page})=>{
 await page.setContent(reviewPage(createSeed(),'development',['m4-3-3']));await expect(page.locator('article')).toHaveCount(1);
 const row=page.locator('article'),selects=row.locator('select');await selects.nth(0).selectOption('approve');await selects.nth(1).selectOption('match');
 await selects.nth(2).selectOption('personal.emergencyContactName');await expect(selects.nth(2).locator('option:checked')).toContainText('敏感，须本人处理');
 await expect(selects.nth(3)).toHaveValue('');
});
