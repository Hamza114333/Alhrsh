import express from 'express';
import {
  getMongoStatus,
  listMongoCollections,
  restoreMongo,
  saveMongoConfig,
  syncMongo,
  testMongo,
} from '../controllers/mongodbController.js';
import { requireAuth, requireRole } from '../middleware.js';

const router = express.Router();

router.get('/status', requireAuth, requireRole('Admin'), getMongoStatus);
router.post('/config', requireAuth, requireRole('Admin'), saveMongoConfig);
router.post('/test', requireAuth, requireRole('Admin'), testMongo);
router.post('/sync', requireAuth, requireRole('Admin'), syncMongo);
router.post('/restore', requireAuth, requireRole('Admin'), restoreMongo);
router.get('/collections', requireAuth, requireRole('Admin'), listMongoCollections);

export default router;
