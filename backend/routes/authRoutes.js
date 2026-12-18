import express from 'express';
import {
  changePassword,
  createRole,
  createUser,
  deleteRole,
  getMe,
  getSession,
  listRoles,
  listUsers,
  login,
  logout,
  updateRole,
  updateUser,
} from '../controllers/authController.js';
import { requireAuth, requireRole } from '../middleware.js';

const router = express.Router();

router.post('/login', login);
router.post('/logout', logout);
router.get('/session', getSession);
router.get('/me', requireAuth, getMe);
router.post('/change-password', requireAuth, changePassword);

router.get('/roles', requireAuth, requireRole('Admin'), listRoles);
router.post('/roles', requireAuth, requireRole('Admin'), createRole);
router.put('/roles/:id', requireAuth, requireRole('Admin'), updateRole);
router.delete('/roles/:id', requireAuth, requireRole('Admin'), deleteRole);

router.get('/users', requireAuth, requireRole('Admin'), listUsers);
router.post('/users', requireAuth, requireRole('Admin'), createUser);
router.put('/users/:id', requireAuth, requireRole('Admin'), updateUser);

export default router;
