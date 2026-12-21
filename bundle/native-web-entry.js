// Use the Host's own login entry; never build a token, cache a URL or open
// the bare origin. The local proxy only accepts a single loopback root ticket.
export function nativeEntryUrl(ctx){
 try{
  const server=ctx.get('webServer'),connection=ctx.get('connection');
  if(server?.host!=='127.0.0.1'||server.protocol!=='http:')throw Error();
  const origin=server.getOrigin();
  if(!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)||new URL(origin).origin!==origin)throw Error();
  let entry;
  if(typeof connection?.authenticatedUrl==='function'){
   entry=connection.authenticatedUrl(origin); // DSH 0.2.x
  }else{
   const entries=[];
   ctx.emit(server,'webserver/entry-url',origin,entries);
   const open=entries.filter(e=>e?.open===true);
   if(open.length!==1)throw Error();
   entry=open[0].url;
  }
  if(typeof entry!=='string'||!entry.startsWith(origin+'/?token=')||entry.includes('#'))throw Error();
  const url=new URL(entry),token=url.searchParams.get('token');
  if(url.origin!==origin||url.pathname!=='/'||url.searchParams.size!==1||!token||token.length>2048||/[\x00-\x1f\x7f]/.test(token))throw Error();
  return url.href;
 }catch{
  // A native error can carry a credential-bearing URL. Never propagate it.
  throw Error('WORKBENCH_CLOUD_UNAVAILABLE');
 }
}
