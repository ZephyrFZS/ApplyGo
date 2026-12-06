import {afterEach,beforeEach,describe,it,expect,vi} from 'vitest';
import {withWaitGuard,ActionWaitError,type WaitGuard} from '../../src/content/action-wait';
import {nextFrames,delay,waitFor} from '../../src/content/dom-utils';
let frame:FrameRequestCallback|undefined;
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('requestAnimationFrame',vi.fn((cb:FrameRequestCallback)=>{frame=cb;return 7;}));vi.stubGlobal('cancelAnimationFrame',vi.fn());});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();frame=undefined;});
describe('有限且可取消的动作等待',()=>{
 it('暂停绘制时有上限，恢复后的旧帧不能重复继续',async()=>{
  let writes=0;const work=withWaitGuard(()=>null,async()=>{await nextFrames(2);writes++;});
  await vi.advanceTimersByTimeAsync(250);await work;expect(writes).toBe(1);frame?.(300);expect(writes).toBe(1);expect(cancelAnimationFrame).toHaveBeenCalledWith(7);
 });
 it('正常帧无需等待后备计时器',async()=>{
  const work=nextFrames(2);frame?.(1);frame?.(2);await work;expect(vi.getTimerCount()).toBe(0);
 });
 it('停止后不继续写，迟到帧不复活旧动作',async()=>{
  let stop=false,writes=0;const work=withWaitGuard(()=>stop?'USER_CANCELLED':null,async()=>{await nextFrames();writes++;});
  const checked=expect(work).rejects.toMatchObject({reasonCode:'USER_CANCELLED'});stop=true;await vi.advanceTimersByTimeAsync(50);await checked;frame?.(100);expect(writes).toBe(0);
 });
 it('长delay在动作截止时结束，不等完整delay',async()=>{
  const end=Date.now()+100;let writes=0;
  const work=withWaitGuard(()=>Date.now()>=end?'TIMEOUT':null,async()=>{await delay(10000);writes++;});
  const checked=expect(work).rejects.toMatchObject({reasonCode:'TIMEOUT'});await vi.advanceTimersByTimeAsync(100);await checked;await vi.advanceTimersByTimeAsync(10000);expect(writes).toBe(0);
 });
 it('停止后waitFor不再读取候选或点击',async()=>{
  let stop=false;const predicate=vi.fn(()=>false);
  const work=withWaitGuard(()=>stop?'USER_CANCELLED':null,()=>waitFor(predicate,10000));
  const checked=expect(work).rejects.toBeInstanceOf(ActionWaitError);stop=true;await vi.advanceTimersByTimeAsync(50);await checked;expect(predicate).toHaveBeenCalledTimes(1);
 });
 it('旧动作没有结束前不启动重叠动作，释放后可启动新动作',async()=>{
  const work=withWaitGuard(()=>null,()=>delay(100));const body=vi.fn(async()=>1);
  await expect(withWaitGuard(()=>null,body)).rejects.toBeInstanceOf(ActionWaitError);expect(body).not.toHaveBeenCalled();await vi.advanceTimersByTimeAsync(100);await work;expect(await withWaitGuard(()=>null,body)).toBe(1);
 });
 it('驱动返回时再次检查截止时间',async()=>{const end=Date.now()+100;await expect(withWaitGuard(()=>Date.now()>=end?'TIMEOUT':null,async()=>{vi.advanceTimersByTime(101);return 1;})).rejects.toMatchObject({reasonCode:'TIMEOUT'});});
 it('无动作作用域的等待不借用后来的取消作用域',async()=>{
  const outside=nextFrames();let cancelled=false;
  const inside=withWaitGuard(()=>cancelled?'USER_CANCELLED':null,()=>delay(500));const checked=expect(inside).rejects.toBeInstanceOf(ActionWaitError);cancelled=true;await vi.advanceTimersByTimeAsync(250);await checked;await outside;
 });
});
