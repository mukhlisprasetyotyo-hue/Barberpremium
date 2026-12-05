import { z } from 'zod';
import { posPaymentMethodSchema } from './pos.js';

export const splitPaymentEntrySchema = z.object({
  method: z.enum(['cash', 'transfer', 'qris', 'package_redeem']),
  amount: z.number().int().min(1),
  referenceNo: z.string().trim().max(80).optional().nullable(),
});

export const restockProductSchema = z.object({
  branchId: z.string().uuid(),
  productId: z.string().uuid(),
  qtyAdded: z.number().int().min(1, 'Jumlah restock minimal 1'),
  minStockAlert: z.number().int().min(0).optional(),
  note: z.string().trim().max(240).optional().nullable(),
});

export const opnameStockSchema = z.object({
  branchId: z.string().uuid(),
  productId: z.string().uuid(),
  actualQty: z.number().int().min(0, 'Stok fisik minimal 0'),
  minStockAlert: z.number().int().min(0).optional(),
  note: z.string().trim().max(240).optional().nullable(),
});

export const createPackageSchema = z.object({
  branchId: z.string().uuid().optional().nullable(),
  name: z.string().trim().min(2, 'Nama paket minimal 2 karakter').max(100),
  price: z.number().int().min(0),
  quotaVisits: z.number().int().min(1).max(100),
  validityDays: z.number().int().min(7).max(730).default(90),
  isActive: z.boolean().default(true),
});

export const sellCustomerPackageSchema = z.object({
  branchId: z.string().uuid(),
  customerId: z.string().uuid(),
  packageId: z.string().uuid(),
  paymentMethod: posPaymentMethodSchema.default('cash'),
});

export const clockInAttendanceSchema = z.object({
  branchId: z.string().uuid(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  photoDataUrl: z.string().max(600_000).optional().nullable(),
});

export const clockOutAttendanceSchema = z.object({
  photoDataUrl: z.string().max(600_000).optional().nullable(),
});

export const publicCreateBookingSchema = z.object({
  customerName: z.string().trim().min(2, 'Nama minimal 2 karakter').max(100),
  customerPhone: z.string().trim().min(9, 'Nomor WhatsApp tidak valid').max(20),
  serviceId: z.string().uuid('Pilih layanan terlebih dahulu'),
  barberId: z.string().uuid().optional().nullable(),
  bookingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal YYYY-MM-DD'),
  slotTime: z.string().regex(/^\d{2}:\d{2}$/, 'Format jam HH:MM'),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const walkInQueueSchema = z.object({
  branchId: z.string().uuid(),
  customerName: z.string().trim().min(2).max(100),
  customerPhone: z.string().trim().max(20).optional().nullable(),
  serviceId: z.string().uuid().optional().nullable(),
  barberId: z.string().uuid().optional().nullable(),
  notes: z.string().trim().max(240).optional().nullable(),
});

export const updateBookingStatusSchema = z.object({
  status: z.enum(['booked', 'checked_in', 'in_service', 'done', 'cancelled', 'no_show']),
});

export type SplitPaymentEntry = z.infer<typeof splitPaymentEntrySchema>;
export type RestockProductInput = z.infer<typeof restockProductSchema>;
export type OpnameStockInput = z.infer<typeof opnameStockSchema>;
export type CreatePackageInput = z.infer<typeof createPackageSchema>;
export type ClockInAttendanceInput = z.infer<typeof clockInAttendanceSchema>;
export type PublicCreateBookingInput = z.infer<typeof publicCreateBookingSchema>;
export type BookingStatus = z.infer<typeof updateBookingStatusSchema>['status'];

/**
 * Haversine distance in meters between two WGS84 GPS coordinates.
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}
