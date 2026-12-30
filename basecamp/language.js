(()=> {
  "use strict";
  const script=document.currentScript;
  const supported=["it","en","de","fr","nl","pl","he","da","sv","no","fi","es","cs","pt"];
  const fullHome=["it","en","de","fr","nl","pl","he"];
  const key="sw-language";
  const normalize=x=>{x=(x||"").toLowerCase().split("-")[0];return ({nb:"no",nn:"no",iw:"he"})[x]||x};
  const valid=x=>supported.includes(x);
  const read=()=>{try{return localStorage.getItem(key)}catch{return null}};
  const save=x=>{if(valid(x))try{localStorage.setItem(key,x)}catch{}};
  const query=new URLSearchParams(location.search);
  // Partner attribution travels only in the URL within the site and to the
  // exact direct request form; no cookie, storage, analytics or OTA sharing.
  const partner=(query.get("partner")||"").trim().toUpperCase();
  const validPartner=/^[A-Z0-9_-]{1,80}$/.test(partner);
  const ownOrigins=new Set([location.origin,"https://softwowcabin.com","https://www.softwowcabin.com"]);
  const bookingPath="/macros/s/AKfycbzQvwWGOSg4akAiBopyhl7sfuUmqKNa5SrYvn95_wqDrSsQ0rOfncyGCwULNcChIv5O/exec";
  function withPartner(href){
    if(!validPartner||!href||href.startsWith("#"))return href;
    let u;try{u=new URL(href,location.href)}catch{return href;}
    const same=ownOrigins.has(u.origin)&&!/(?:\.[a-z0-9]+)$/i.test(u.pathname.replace(/index\.html$/i,""));
    const booking=u.origin==="https://script.google.com"&&u.pathname===bookingPath;
    if(!same&&!booking)return href;
    // Explicit link parameters take precedence, e.g. a different campaign link.
    if(!u.searchParams.has("partner"))u.searchParams.set("partner",partner);
    return u.href;
  }
  const explicit=normalize(query.get("lang"));
  const browser=(navigator.languages||[navigator.language]).map(normalize).find(valid)||"en";
  const preferred=valid(explicit)?explicit:valid(read())?read():browser;
  if(valid(explicit))save(explicit);
  const page=script.dataset.page;
  const staticLang=script.dataset.staticLang||script.dataset.homeLang;
  const pagePath=slug=>"/basecamp/"+(slug==="basecamp"?"":slug+"/");
  const localized=(slug,lang)=>lang==="it"?pagePath(slug).replace("/basecamp/","/basecamp/it/"):pagePath(slug)+"?lang="+lang;
  const home=lang=>fullHome.includes(lang)?(lang==="it"?"/":"/"+lang+"/"):localized("basecamp",lang);
  const langMenu=()=>document.querySelectorAll("details.sw82-language a[lang],a[data-sw-lang]");
  const configureMenu=()=>{
    for(const a of langMenu()){
      const lang=normalize(a.getAttribute("lang")||a.dataset.swLang);
      if(!valid(lang))continue;
      if(page)a.setAttribute("href",localized(page,lang));
      a.dataset.swLang=lang;
    }
  };
  document.addEventListener("click",event=>{
    const a=event.target.closest("a[data-sw-lang],details.sw82-language a[lang]");
    if(a)save(normalize(a.dataset.swLang||a.getAttribute("lang")));
  });
  if(page&&!staticLang){
    let lang=preferred;
    if(lang==="it"){
      const u=new URL(localized(page,"it"),location.origin);
      for(const [k,v] of query)if(k!=="lang")u.searchParams.set(k,v);
      u.hash=location.hash; location.replace(u);return;
    }
    const rich=document.querySelector("#bc-rich")?.cloneNode(true);
    if(lang!=="en"){
      const template=document.querySelector("#bc-l-"+lang);
      if(template){
        document.title=template.dataset.title;
        document.body.replaceChildren(template.content.cloneNode(true));
        document.documentElement.lang=lang;
        document.documentElement.dir=lang==="he"?"rtl":"ltr";
      }else lang="en";
    }
    const fallback=document.querySelector("#bc-rich-fallback");
    if(fallback&&rich){
      const note=document.createElement("p");note.className="bc-notice";note.lang="en";
      note.textContent="Detailed local guide available in English.";
      rich.lang="en";rich.dir="ltr";fallback.replaceWith(note,rich);
    }
    // Keep an explicit language when moving between experience pages.
    for(const a of document.querySelectorAll("a[href]")){
      const u=new URL(a.getAttribute("href"),location.href);
      if(u.origin!==location.origin)continue;
      const match=u.pathname.match(/^\/basecamp\/(?:it\/)?(?:(ski|ride|drive|hike|explore|relax|partners)\/)?(?:index\.html)?$/);
      if(match&&!a.closest("details.sw82-language")){
        const target=new URL(localized(match[1]||"basecamp",lang),location.origin);
        for(const [k,v] of u.searchParams)if(k!=="lang")target.searchParams.set(k,v);
        target.hash=u.hash;a.href=target.pathname+target.search+target.hash;
      }
    }
    const select=document.querySelector("#bc-lang");
    if(select){select.value=lang;select.addEventListener("change",()=>{save(select.value);location.assign(withPartner(localized(page,select.value)))})}
    if(location.hash)requestAnimationFrame(()=>{try{document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView()}catch{}});
  }
  configureMenu();
  // Keep the canonical homepage stable for crawlers and visitors arriving via a search result.
  // Suggest the detected language instead of forcing a redirect.
  if(script.dataset.homeLang==="it"&&!query.has("lang")&&preferred!=="it"){
    const menu=document.querySelector("details.sw82-language");
    if(menu){const link=document.createElement("a");link.className="bc-language-suggestion";
      link.lang=preferred;link.dataset.swLang=preferred;link.href=home(preferred);
      const names={en:"English",de:"Deutsch",fr:"Français",nl:"Nederlands",pl:"Polski",he:"עברית",da:"Dansk",sv:"Svenska",no:"Norsk",fi:"Suomi",es:"Español",cs:"Čeština",pt:"Português"};
      link.textContent=names[preferred];link.title="Preferred language / Lingua preferita";
      menu.insertAdjacentElement("afterend",link);}
  }
  if(validPartner)for(const a of document.querySelectorAll("a[href]")){const href=a.getAttribute("href");const tracked=withPartner(href);if(tracked!==href)a.setAttribute("href",tracked);}
})();
