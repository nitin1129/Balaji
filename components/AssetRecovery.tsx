/*
 * Self-repair for a page caught mid-deploy. Each deploy renames the site's CSS and script files and
 * drops the old ones, so a page that arrives during the switch can ask for files the server no longer
 * (or not yet) has: it then shows unstyled, as plain text and black shapes. If one of our own
 * /_next/static files fails, reload after a short wait, at most three times per tab (2 s, 5 s, 10 s);
 * a page that loads cleanly clears the count. Goes first in <head>, before the files it watches.
 */

const SCRIPT = `(function(){
var K='br-asset-retry',W=[2000,5000,10000],failed=false;
addEventListener('error',function(e){
  var t=e.target;
  if(!t||(t.tagName!=='LINK'&&t.tagName!=='SCRIPT'))return;
  var u=t.href||t.src||'';
  if(u.indexOf('/_next/static/')<0||failed)return;
  failed=true;
  var n=0;
  try{n=+sessionStorage.getItem(K)||0;}catch(_){return;}
  if(n>=W.length)return;
  try{sessionStorage.setItem(K,String(n+1));}catch(_){return;}
  setTimeout(function(){location.reload();},W[n]);
},true);
addEventListener('load',function(){if(!failed){try{sessionStorage.removeItem(K);}catch(_){}}});
})();`;

export default function AssetRecovery() {
  return <script id="asset-recovery" dangerouslySetInnerHTML={{ __html: SCRIPT }} />;
}
