import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import logistiqueRoutes from './logistique.routes.js';

const router = Router();
router.use(authenticate);

router.use('/', logistiqueRoutes);

export default router;
