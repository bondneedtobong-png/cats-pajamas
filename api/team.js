import { readBody, ok, badRequest, forbidden, serverError, applyCors, json } from './_lib/http.js';
import { getUser } from './_lib/session.js';
import {
  getTeamMembers, createTeamMember, updateTeamMember, deleteTeamMember, moveTeamMember,
} from './_lib/team.js';

const photoFields = ['photoUrl','photoWorkUrl','photoFunUrl'];
const managed = /^\/uploads\/events\/club-media\/team-[a-f0-9-]{36}-\d+-\d+\.webp$/;

async function cleanup(old) {
  if(!old)return;
  const links = new Set(photoFields.map(key=>old[key]).filter(src=>managed.test(src)));
  if(!links.size)return;
  try {
    const remaining=await getTeamMembers({activeOnly:false});
    const {unlink}=await import('node:fs/promises');
    const {join,basename}=await import('node:path');
    const {EVENT_UPLOADS_DIR}=await import('./_lib/eventPhotos.js');
    for(const src of links){
      if(remaining.some(m=>photoFields.some(key=>m[key]===src)))continue;
      await unlink(join(EVENT_UPLOADS_DIR,'club-media',basename(src))).catch(e=>{if(e.code!=='ENOENT')throw e});
    }
  } catch(error) {
    console.error('[team] photo cleanup failed',error.message);
  }
}

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  try {
    const user = await getUser(req);

    // ─── GET: team list (public = active only; admin = everything) ────────
    if (req.method === 'GET') {
      const { admin } = req.query;
      if (admin) {
        if (!user || !['admin','editor'].includes(user.role)) return forbidden(res);
        return ok(res, { members: await getTeamMembers({ activeOnly: false }) });
      }
      return ok(res, { members: await getTeamMembers({ activeOnly: true }) });
    }

    // ─── POST: admin CRUD ──────────────────────────────────────────────────
    if (req.method === 'POST') {
      if (!user || !['admin','editor'].includes(user.role)) return forbidden(res);
      const body = await readBody(req);
      switch (body.action) {
        case 'create': return ok(res, { member: await createTeamMember(body.data || {}) });
        case 'update':
        case 'delete': {
          const deleting=body.action==='delete';
          const changesPhotos=deleting || photoFields.some(k=>Object.hasOwn(body.data||{},k));
          const old=changesPhotos && (await getTeamMembers({activeOnly:false})).find(m=>m.id===body.id);
          const result=deleting ? await deleteTeamMember(body.id) : await updateTeamMember(body.id,body.data||{});
          await cleanup(old);
          return ok(res,deleting?{}:{member:result});
        }
        case 'move':   return ok(res, { members: await moveTeamMember(body.id, body.direction) });
        default: return badRequest(res, 'Неизвестное действие');
      }
    }

    return badRequest(res, 'Метод не поддерживается');
  } catch (e) {
    if (e.status === 409 || e.status === 400) return json(res, e.status, { error: e.message });
    if (/обязательно|не найден/.test(e.message)) return badRequest(res, e.message);
    return serverError(res, e);
  }
}
