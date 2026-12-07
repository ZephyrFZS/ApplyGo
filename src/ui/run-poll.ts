/** Only retries GET_RUN reads; never restarts writes or model calls. */
export function pollRunProgress<T>(options: {
  current(): boolean; read(): Promise<T>; changed(value:T): boolean;
  reload():void; notice(failed:boolean,exhausted:boolean):void;
}): void {
  let failures=0;
  const poll=()=>window.setTimeout(()=>{
    if(!options.current())return;
    void options.read().then(value=>{
      if(!options.current())return;
      failures=0;options.notice(false,false);
      if(options.changed(value))options.reload();else poll();
    }).catch(()=>{
      if(!options.current())return;
      failures++;options.notice(true,failures>=3);
      if(failures<3)poll();
    });
  },600);
  poll();
}
