import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { EVENT_UPLOADS_DIR } from './_lib/eventPhotos.js';
import { getUser } from './_lib/session.js';
import { ok, badRequest, forbidden, serverError, applyCors, readBody } from './_lib/http.js';

import manifest from '../src/data/galleryPhotos.generated.json' with { type: 'json' };

const originals = manifest.photos.map(p=>({...p, original:true,
  name:'original-'+createHash('sha256').update(p.src).digest('hex')
}));
const dir = path.join(EVENT_UPLOADS_DIR, 'club-media');
const filePattern = /^wall-[a-f0-9-]{36}-(\d+)-(\d+)\.webp$/;
const url = name => '/uploads/events/club-media/' + name;
async function photos() {
  await mkdir(dir, {recursive:true});
  const files = await readdir(dir);
  const uploads = files.flatMap(name => {
    const m = name.match(filePattern);
    return m ? [{name, src:url(name), w:Number(m[1]), h:Number(m[2])}] : [];
  });
  const archived = originals.filter(p=>files.includes('.removed-'+p.name));
  return {photos:[...uploads,...originals.filter(p=>!archived.includes(p))],archived};
}
export default async function gallery(req,res) {
  if (applyCors(req,res)) return;
  try {
    res.setHeader('Cache-Control','no-store');
    if (req.method === 'GET') {
      const {photos:items,archived}=await photos();
      if(!req.query.admin) return ok(res,{photos:items});
      if(!['admin','editor'].includes((await getUser(req))?.role))return forbidden(res);
      return ok(res,{photos:items,archived});
    }
    if (req.method !== 'POST' || !['admin','editor'].includes((await getUser(req))?.role)) return forbidden(res);
    const body = await readBody(req);
    // The static collection is rebuilt from source. Keep removal markers outside the build.
    if (originals.some(p=>p.name===body.name) && ['remove','restore'].includes(body.action)){
      await mkdir(dir,{recursive:true});
      const marker=path.join(dir,'.removed-'+body.name);
      if(body.action==='remove')await writeFile(marker,'');
      else await unlink(marker).catch(e=>{if(e.code!=='ENOENT')throw e});
      return ok(res,await photos());
    }
    if (body.action === 'remove' && typeof body.name === 'string' && filePattern.test(body.name)) {
      await unlink(path.join(dir,body.name)).catch(e=>{if(e.code!=='ENOENT')throw e});
      return ok(res,await photos());
    }
    if (!['wall','team'].includes(body.action) || typeof body.image !== 'string') return badRequest(res,'Выберите фотографию');
    const bytes = Buffer.from(body.image,'base64');
    if (bytes.length > 8*1024*1024) return badRequest(res,'Максимальный размер 8 МБ');
    await mkdir(dir,{recursive:true});
    const id = randomUUID();
    const tmp = path.join(dir,id+'.tmp');
    let info;
    try {
      const img = sharp(bytes,{limitInputPixels:40000000});
      if (!['jpeg','png','webp'].includes((await img.metadata()).format)) return badRequest(res,'Поддерживаются JPEG, PNG, WebP');
      info = await img.rotate().resize({width:1500,height:1800,fit:'inside',withoutEnlargement:true}).webp({quality:85}).toFile(tmp);
    } catch {
      await unlink(tmp).catch(()=>{});
      return badRequest(res,'Не удалось обработать фото. Проверьте формат и размер.');
    }
    const name = body.action+'-'+id+'-'+info.width+'-'+info.height+'.webp';
    await rename(tmp,path.join(dir,name));
    return ok(res,{src:url(name)});
  } catch(e){return serverError(res,e)}
}
