// Preserve an openly supplied partner code through navigation and into the direct
// request form. No cookies, persistent browser storage or external analytics.
(()=>{
  const partner=(new URLSearchParams(location.search).get('partner')||'').trim().toUpperCase();
  if(!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(partner))return;
  const directPath='/macros/s/AKfycbzQvwWGOSg4akAiBopyhl7sfuUmqKNa5SrYvn95_wqDrSsQ0rOfncyGCwULNcChIv5O/exec';
  function decorate(a){
    const href=a.getAttribute('href');
    if(!href||href.startsWith('#')||a.hasAttribute('download'))return;
    let u;try{u=new URL(href,location.href)}catch{return;}
    const internal=u.origin===location.origin&&(u.pathname.endsWith('/')||/\.html?$/i.test(u.pathname));
    const direct=u.protocol==='https:'&&u.hostname==='script.google.com'&&u.pathname===directPath;
    if(!internal&&!direct)return;
    if(u.searchParams.get('partner')===partner)return;
    u.searchParams.set('partner',partner);
    a.setAttribute('href',u.href);
  }
  function decorateAll(){document.querySelectorAll('a[href]').forEach(decorate)}
  decorateAll();
  new MutationObserver(decorateAll).observe(document.body,{subtree:true,childList:true});
})();
