import { readBody, ok, badRequest, forbidden, serverError, applyCors } from './_lib/http.js';
import { getUser } from './_lib/session.js';
import { getReviews, saveManual, reorderReviews, deleteReview } from './_lib/reviews.js';

export default async function handler(req, res) {
  if (applyCors(req, res)) return;
  try {
    const user = await getUser(req);

    // ─── GET: reviews (public = active only; admin = everything) ───────
    if (req.method === 'GET') {
      const { admin } = req.query;
      if (admin) {
        if (!user || user.role !== 'admin') return forbidden(res);
        return ok(res, { reviews: await getReviews({ publicOnly: false }) });
      }
      return ok(res, { reviews: await getReviews({ publicOnly: true }) });
    }

    // ─── POST: admin CRUD ──────────────────────────────────────────────────
    if (req.method === 'POST') {
      if (!user || user.role !== 'admin') return forbidden(res);
      const body = await readBody(req);
      switch (body.action) {
        case 'reorder': await reorderReviews(body.ids); return ok(res, {});
        case 'create': return ok(res, { review: await saveManual(body.data || {}) });
        case 'update': if(!body.id)return badRequest(res,'Отзыв не найден'); return ok(res, { review: await saveManual(body.data || {},body.id) });
        case 'delete': await deleteReview(body.id); return ok(res, {});
        default: return badRequest(res, 'Неизвестное действие');
      }
    }

    return badRequest(res, 'Метод не поддерживается');
  } catch (e) {
    if(e.message==="DUPLICATE_REVIEW")return badRequest(res,"Эта ссылка уже добавлена");
    if (/Укажите|Обновите|Проверьте|обязательн|не найден/.test(e.message)) return badRequest(res, e.message);
    return serverError(res, e);
  }
}
