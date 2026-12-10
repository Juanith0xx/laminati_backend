import { Router } from 'express';
import { getStudioColorMatch,getStudioCollections,getStudioDecors,getStudioDecor,getStudioStatistics } from '../controllers/studioColor.controller.js';
const router=Router();
// Mounted only when STUDIO_API_ENABLED=true. Read-only public preview, not app authentication.
router.get('/color-match',getStudioColorMatch);
router.get('/collections',getStudioCollections);
router.get('/decors',getStudioDecors);
router.get('/decors/:code',getStudioDecor);
router.get('/statistics',getStudioStatistics);
export default router;
