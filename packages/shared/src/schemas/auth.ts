import { z } from 'zod';

export const registerTenantSchema = z.object({
  brandName: z.string().trim().min(2, 'Nama brand minimal 2 karakter').max(100),
  branchName: z.string().trim().min(2, 'Nama cabang pertama minimal 2 karakter').max(100).optional(),
  ownerName: z.string().trim().min(2, 'Nama pemilik minimal 2 karakter').max(100),
  ownerPhone: z.string().trim().min(9, 'Nomor WhatsApp tidak valid').max(20),
  email: z.string().trim().toLowerCase().email('Format email tidak valid'),
  password: z.string().min(8, 'Password minimal 8 karakter').max(72),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid'),
  password: z.string().min(1, 'Password wajib diisi'),
});

export const superAdminLoginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid'),
  password: z.string().min(1, 'Password wajib diisi'),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(10, 'Refresh token tidak valid'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid'),
});

export const resetPasswordConfirmSchema = z.object({
  token: z.string().min(16, 'Token reset tidak valid'),
  newPassword: z.string().min(8, 'Password baru minimal 8 karakter').max(72),
});

export type RegisterTenantInput = z.infer<typeof registerTenantSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type SuperAdminLoginInput = z.infer<typeof superAdminLoginSchema>;
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordConfirmInput = z.infer<typeof resetPasswordConfirmSchema>;
