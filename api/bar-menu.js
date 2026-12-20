import { readBody, ok, badRequest, forbidden, serverError, applyCors, json } from './_lib/http.js';
import { getUser } from './_lib/session.js';
import { getBarMenu, setBarMenu } from './_lib/barMenu.js';

// Чтение и запись доступны только администратору.
export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  try {
    if (req.method === 'GET') {
      const user = await getUser(req);
      if (user?.role !== 'admin') return forbidden(res);
      return ok(res, await getBarMenu());
    }

    if (req.method === 'POST') {
      const user = await getUser(req);
      if (!user || user.role !== 'admin') return forbidden(res);
      const body = await readBody(req);
      if (body.action === 'save') {
        return ok(res, await setBarMenu(body.data || {}, body.configRevision));
      }
      return badRequest(res, 'Неизвестное действие');
    }

    return badRequest(res, 'Метод не поддерживается');
  } catch (e) {
    if (e.status === 409) return json(res, 409, { error: e.message });
    if (/пустой|обязательно/.test(e.message)) return badRequest(res, e.message);
    return serverError(res, e);
  }
}
