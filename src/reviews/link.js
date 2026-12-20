export function reviewLink(value) {
  if (!value?.trim()) return {url:'',key:'',label:'Гость клуба'};
  try {
    const u=new URL(value.trim());
    if (u.protocol!=='https:' || u.username || u.password || u.port || u.href.length>1800) return null;
    const h=u.hostname.replace(/^www\./,'');
    const y=/^yandex\.(ru|com|by|kz)$/.test(h) && /^\/(maps|profile)\//.test(u.pathname) || h==='yandex.com.tr' && u.pathname.startsWith('/maps/') || h==='ya.ru' && u.pathname.startsWith('/maps/');
    const gis=/^(2gis\.(ru|kz|com)|go\.2gis\.com)$/.test(h);
    if (!y&&!gis || u.pathname==='/') return null;
    const url=u.href;
    for(const k of [...u.searchParams.keys()]) if(/^(utm_|yclid$|gclid$|share$|si$|ll$|z$|lang$|from$|source$)/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    const id=u.searchParams.get('reviews[publicId]')||u.searchParams.get('reviewId')||u.searchParams.get('review_id');
    const label=y?'Яндекс Карты':'2ГИС';
    return {url,label,key:id?label+':'+id:h+u.pathname.replace(/\/$/,'')+u.search+u.hash};
  } catch {return null}
}
