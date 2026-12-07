import { beforeEach, expect, it, vi } from 'vitest';
const fixture = vi.hoisted(() => ({ active: [] as any[], state: { recentRuns: [] as any[] } }));
vi.mock('../../src/background/storage', () => ({
  getActiveRuns: async () => fixture.active,
  removeActiveRun: async (id: string) => { fixture.active = fixture.active.filter(meta => meta.runId !== id); },
  mutate: async (_options: unknown, work: any) => { const outcome = work({ state: fixture.state }); fixture.state = outcome.state; },
}));
import { reconcileActiveRuns } from '../../src/background/coordinator';
beforeEach(() => {
  fixture.active = [{ runId:'orphan',tabId:7,nonce:'fixture-nonce' }];
  vi.stubGlobal('chrome', { tabs: { sendMessage: vi.fn(async () => ({ok:true,data:{alive:true,running:false}})) } });
});
it.each(['scanning','filling'])('orphaned %s is interrupted even when content is still alive', async phase => {
  fixture.state = { recentRuns:[{id:'orphan',phase,finishedAt:null,fields:[{fieldId:'f',outcome:'ready',reasonCode:'READY_TO_FILL'}]}] };
  await reconcileActiveRuns();
  expect(fixture.state.recentRuns[0]).toMatchObject({phase:'interrupted',fields:[{outcome:'pending',reasonCode:'STALE_PAGE'}]});
  expect(fixture.state.recentRuns[0].finishedAt).toEqual(expect.any(String));
  expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(7,expect.objectContaining({type:'CANCEL_EXECUTION'}),{frameId:0});
  expect(fixture.active).toEqual([]);
});
it('archived completed reports remain completed and no actions are replayed', async () => {
  fixture.state = {recentRuns:[{id:'orphan',phase:'completed',finishedAt:'2026-12-06T00:00:00.000Z',fields:[]}]};
  await reconcileActiveRuns();
  expect(fixture.state.recentRuns[0].phase).toBe('completed');
  expect(chrome.tabs.sendMessage).toHaveBeenCalledTimes(1);
  expect(fixture.active).toEqual([]);
});
