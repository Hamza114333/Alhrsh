import express from 'express';
import {
  createAdjustment,
  createIncentive,
  createInvoice,
  createPayment,
  createSupplier,
  deleteAdjustment,
  deleteIncentive,
  deleteInvoice,
  deletePayment,
  getSupplierDashboard,
  getSupplierReport,
  listIncentives,
  listInvoices,
  listPayments,
  listSuppliers,
  previewEligiblePeriodSales,
  updateIncentive,
  updateInvoice,
  updatePayment,
  updateReconciliationItem,
  updateSupplier,
} from '../controllers/supplierAccountController.js';
import { requireAuth, requirePermission } from '../middleware.js';

const router = express.Router();

router.get('/', requireAuth, requirePermission('manage_suppliers'), listSuppliers);
router.post('/', requireAuth, requirePermission('manage_suppliers'), createSupplier);
router.put('/:id', requireAuth, requirePermission('manage_suppliers'), updateSupplier);

router.get('/:id/dashboard', requireAuth, requirePermission('manage_suppliers'), getSupplierDashboard);

router.get('/:id/invoices', requireAuth, requirePermission('manage_suppliers'), listInvoices);
router.post('/:id/invoices', requireAuth, requirePermission('manage_suppliers'), createInvoice);
router.put('/:id/invoices/:invoiceId', requireAuth, requirePermission('manage_suppliers'), updateInvoice);
router.delete('/:id/invoices/:invoiceId', requireAuth, requirePermission('manage_suppliers'), deleteInvoice);

router.get('/:id/payments', requireAuth, requirePermission('manage_suppliers'), listPayments);
router.post('/:id/payments', requireAuth, requirePermission('manage_suppliers'), createPayment);
router.put('/:id/payments/:paymentId', requireAuth, requirePermission('manage_suppliers'), updatePayment);
router.delete('/:id/payments/:paymentId', requireAuth, requirePermission('manage_suppliers'), deletePayment);

router.get('/:id/incentives/eligible-preview', requireAuth, requirePermission('manage_suppliers'), previewEligiblePeriodSales);
router.get('/:id/incentives', requireAuth, requirePermission('manage_suppliers'), listIncentives);
router.post('/:id/incentives', requireAuth, requirePermission('manage_suppliers'), createIncentive);
router.put('/:id/incentives/:incentiveId', requireAuth, requirePermission('manage_suppliers'), updateIncentive);
router.delete('/:id/incentives/:incentiveId', requireAuth, requirePermission('manage_suppliers'), deleteIncentive);

router.post('/:id/adjustments', requireAuth, requirePermission('manage_suppliers'), createAdjustment);
router.delete('/:id/adjustments/:adjustmentId', requireAuth, requirePermission('manage_suppliers'), deleteAdjustment);

router.post('/:id/reconciliation/item', requireAuth, requirePermission('manage_suppliers'), updateReconciliationItem);
router.get('/:id/reports/:reportType', requireAuth, requirePermission('manage_suppliers'), getSupplierReport);

export default router;
