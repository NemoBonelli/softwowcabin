(()=>{const s=document.currentScript, supported=["it", "en", "de", "fr", "nl", "pl", "he", "da", "sv", "no", "fi", "es", "cs", "pt"], old=["it", "en", "de", "fr", "nl", "pl", "he"], key='sw-language';
const valid=x=>supported.includes(x);const normalize=x=>{x=(x||'').toLowerCase().split('-')[0];return ({nb:'no',nn:'no',iw:'he'})[x]||x};
const store=x=>{try{localStorage.setItem(key,x)}catch{}};
const get=()=>{try{return localStorage.getItem(key)}catch{return null}};
const q=new URLSearchParams(location.search), explicit=normalize(q.get('lang'));
const preferred=()=>valid(explicit)?explicit:valid(get())?get():(navigator.languages||[navigator.language]).map(normalize).find(valid)||'en';
document.addEventListener('click',e=>{const a=e.target.closest('a[data-sw-lang]');if(a)store(a.dataset.swLang)});
if(s.dataset.homeLang==='it'&&!location.hash&&!q.has('lang')&&[...q.keys()].every(k=>k.startsWith('utm_'))){const lang=preferred();if(lang!=='it'){const target=old.includes(lang)?lang+'/index.html':'basecamp/index.html?lang='+lang;const url=new URL(target,location.href);for(const [k,v] of q)url.searchParams.set(k,v);location.replace(url);return}}
if(s.dataset.page){const lang=preferred();if(lang!=='en'){const t=document.querySelector('#bc-l-'+lang);if(t){document.title=t.dataset.title;document.body.replaceChildren(t.content.cloneNode(true));document.documentElement.lang=lang;document.documentElement.dir=lang==='he'?'rtl':'ltr'}}const select=document.querySelector('#bc-lang');if(select){select.value=lang;select.addEventListener('change',()=>{store(select.value);const u=new URL(location.href);u.searchParams.set('lang',select.value);location.assign(u)})}}
})();