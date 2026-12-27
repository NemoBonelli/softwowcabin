(()=>{const s=document.currentScript, supported=["it", "en", "de", "fr", "nl", "pl", "he", "da", "sv", "no", "fi", "es", "cs", "pt"], old=["it", "en", "de", "fr", "nl", "pl", "he"], key='sw-language';
const valid=x=>supported.includes(x);const normalize=x=>{x=(x||'').toLowerCase().split('-')[0];return ({nb:'no',nn:'no',iw:'he'})[x]||x};
const store=x=>{try{localStorage.setItem(key,x)}catch{}};
const get=()=>{try{return localStorage.getItem(key)}catch{return null}};
const q=new URLSearchParams(location.search), explicit=normalize(q.get('lang'));
const preferred=()=>valid(explicit)?explicit:valid(get())?get():(navigator.languages||[navigator.language]).map(normalize).find(valid)||'en';
document.addEventListener('click',e=>{const a=e.target.closest('a[data-sw-lang]');if(a)store(a.dataset.swLang)});
if(s.dataset.page){const lang0=preferred();
const rich=document.querySelector('#bc-rich')?.cloneNode(true);const lang=lang0;if(lang!=='en'){const t=document.querySelector('#bc-l-'+lang);if(t){document.title=t.dataset.title;document.body.replaceChildren(t.content.cloneNode(true));document.documentElement.lang=lang;document.documentElement.dir=lang==='he'?'rtl':'ltr'}}const fallback=document.querySelector('#bc-rich-fallback');if(fallback&&rich){const note=document.createElement('p');note.className='bc-notice';note.lang='en';note.textContent='Detailed local guide available in English.';rich.lang='en';rich.dir='ltr';fallback.replaceWith(note,rich)}const select=document.querySelector('#bc-lang');if(select){select.value=lang;select.addEventListener('change',()=>{store(select.value);const u=new URL(location.href);u.searchParams.set('lang',select.value);location.assign(u)})}if(location.hash){requestAnimationFrame(()=>{try{document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView()}catch{}})}}
})();
// Load the shared partner URL handler only when partner attribution is requested.
(()=>{if(!new URLSearchParams(location.search).has('partner')||document.getElementById('sw-partner-attribution'))return;const s=document.createElement('script');s.id='sw-partner-attribution';s.src='/partner-attribution.js';document.head.appendChild(s);})();
