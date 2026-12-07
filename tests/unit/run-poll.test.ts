import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pollRunProgress } from '../../src/ui/run-poll';
beforeEach(()=>{vi.useFakeTimers();vi.stubGlobal('window',{setTimeout});});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
function setup(read:()=>Promise<number>){
 let active=true;const reload=vi.fn(),notice=vi.fn();
 pollRunProgress({current:()=>active,read,changed:value=>value===1,reload,notice});
 return {reload,notice,leave:()=>{active=false;}};
}
it('recovers a transient read failure and reloads changed progress',async()=>{
 const read=vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue(1),s=setup(read);
 await vi.advanceTimersByTimeAsync(1200);expect(read).toHaveBeenCalledTimes(2);expect(s.reload).toHaveBeenCalledOnce();expect(s.notice).toHaveBeenLastCalledWith(false,false);
});
it('stops after three consecutive read failures without restarting a task',async()=>{
 const read=vi.fn().mockRejectedValue(new Error()),s=setup(read);
 await vi.advanceTimersByTimeAsync(6000);expect(read).toHaveBeenCalledTimes(3);expect(s.notice).toHaveBeenLastCalledWith(true,true);expect(s.reload).not.toHaveBeenCalled();
});
it('does not read after leaving the current route',async()=>{
 const read=vi.fn(),s=setup(read);s.leave();await vi.advanceTimersByTimeAsync(600);expect(read).not.toHaveBeenCalled();
});
it('ignores a late response after leaving the route',async()=>{
 let resolve!:(value:number)=>void;const s=setup(()=>new Promise<number>(r=>{resolve=r;}));
 await vi.advanceTimersByTimeAsync(600);s.leave();resolve(1);await vi.advanceTimersByTimeAsync(600);expect(s.reload).not.toHaveBeenCalled();expect(s.notice).not.toHaveBeenCalled();
});
