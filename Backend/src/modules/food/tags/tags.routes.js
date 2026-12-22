import express from 'express';
import * as tags from './tagEngine.service.js';

const send = (fn) => async (req, res, next) => {
    try {
        res.status(200).json({ success: true, message: 'OK', data: await fn(req) });
    } catch (error) {
        next(error);
    }
};

/** Admin: Bestseller management. Mounted at /admin/tags behind the admin guard. */
export const tagAdminRoutes = express.Router();
tagAdminRoutes.get('/settings', send(() => tags.getTagSettings()));
tagAdminRoutes.put('/settings', send((req) => tags.updateTagSettings(req.body)));
tagAdminRoutes.get('/restaurants', send((req) => tags.listRestaurantTags(req.query)));
tagAdminRoutes.get('/dishes', send((req) => tags.listDishTags(req.query)));
tagAdminRoutes.get('/history', send((req) => tags.listTagHistory(req.query)));
tagAdminRoutes.post('/overrides', send((req) => tags.setTagOverride(req.body, req.user?.userId)));
tagAdminRoutes.delete('/overrides', send((req) => tags.removeTagOverride({ ...req.query, ...req.body }, req.user?.userId)));
tagAdminRoutes.post('/recalculate', send(() => tags.runTagEngine()));

/** Restaurant partner: read their tags, set Recommended and their own Bestseller picks. Mounted behind requireRestaurant. */
export const tagRestaurantRoutes = express.Router();
tagRestaurantRoutes.get('/', send((req) => tags.getRestaurantTagInsights(req.user?.userId)));
tagRestaurantRoutes.patch('/dishes/:id/recommended', send((req) =>
    tags.setDishRecommended(req.user?.userId, req.params.id, req.body?.isRecommended)));
tagRestaurantRoutes.patch('/dishes/:id/bestseller', send((req) =>
    tags.setDishBestseller(req.user?.userId, req.params.id, req.body?.isBestseller)));
