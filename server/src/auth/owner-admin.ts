import { hashPassword } from "better-auth/crypto";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { normalizeBdPhone } from "../lib/normalize.js";

const MAX_ACTIVE_OWNERS = 2;

export const createOwnerInputSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  email: z.email("Invalid email address").transform((val) => val.toLowerCase()),
  phone: z
    .string()
    .trim()
    .optional()
    .transform((val) => (val && val.length > 0 ? normalizeBdPhone(val) : null)),
  password: z
    .string()
    .min(12, "Password must be at least 12 characters")
    .max(128, "Password must be at most 128 characters"),
});

export const resetModeSchema = z.enum(["password", "2fa", "both"]);
export type ResetOwnerMode = z.infer<typeof resetModeSchema>;

const resetOwnerInputSchema = z
  .object({
    email: z
      .email("Invalid email address")
      .transform((val) => val.toLowerCase()),
    mode: resetModeSchema,
    newPassword: z
      .string()
      .min(12, "Password must be at least 12 characters")
      .max(128, "Password must be at most 128 characters")
      .optional(),
    reason: z
      .string()
      .trim()
      .min(3, "Please provide a short reason (at least 3 characters)")
      .max(500),
  })
  .refine(
    (data) =>
      data.mode === "2fa" ||
      (typeof data.newPassword === "string" && data.newPassword.length >= 12),
    {
      message: "New password (min 12 characters) is required for password reset",
      path: ["newPassword"],
    },
  );

export async function createOwnerAccount(input: {
  name: string;
  email: string;
  phone?: string;
  password: string;
}) {
  const parsed = createOwnerInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid owner input");
  }

  const hashedPassword = await hashPassword(parsed.data.password);

  return prisma.$transaction(async (tx) => {
    const activeOwnerCount = await tx.user.count({
      where: {
        role: "OWNER",
        isActive: true,
      },
    });

    if (activeOwnerCount >= MAX_ACTIVE_OWNERS) {
      throw new Error(
        `Cannot create Owner: maximum of ${MAX_ACTIVE_OWNERS} active Owners already exists`,
      );
    }

    const existing = await tx.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true },
    });

    if (existing) {
      throw new Error("A user with this email already exists");
    }

    const user = await tx.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email,
        emailVerified: true,
        phone: parsed.data.phone,
        role: "OWNER",
        isActive: true,
        twoFactorEnabled: false,
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
      },
    });

    await tx.account.create({
      data: {
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: hashedPassword,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId: null,
        entityType: "USER",
        entityId: user.id,
        action: "OWNER_CREATED_CLI",
        afterData: {
          role: user.role,
          isActive: true,
          twoFactorEnabled: false,
        },
        reason: "Owner account created via terminal CLI",
      },
    });

    return user;
  });
}

export async function resetOwnerAccount(input: {
  email: string;
  mode: ResetOwnerMode;
  newPassword?: string;
  reason: string;
}) {
  const parsed = resetOwnerInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid reset input");
  }

  const { email, mode, newPassword, reason } = parsed.data;
  const resetPassword = mode === "password" || mode === "both";
  const resetTwoFactor = mode === "2fa" || mode === "both";

  const hashedPassword =
    resetPassword && newPassword ? await hashPassword(newPassword) : null;

  return prisma.$transaction(async (tx) => {
    const owner = await tx.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        role: true,
        twoFactorEnabled: true,
      },
    });

    if (!owner || owner.role !== "OWNER") {
      throw new Error("No Owner account found for that email");
    }

    if (resetPassword && hashedPassword) {
      const existingAccount = await tx.account.findFirst({
        where: {
          userId: owner.id,
          providerId: "credential",
        },
        select: { id: true },
      });

      if (existingAccount) {
        await tx.account.update({
          where: { id: existingAccount.id },
          data: { password: hashedPassword },
        });
      } else {
        await tx.account.create({
          data: {
            userId: owner.id,
            accountId: owner.id,
            providerId: "credential",
            password: hashedPassword,
          },
        });
      }
    }

    if (resetTwoFactor) {
      await tx.twoFactor.deleteMany({
        where: { userId: owner.id },
      });
      await tx.user.update({
        where: { id: owner.id },
        data: { twoFactorEnabled: false },
      });
    }

    const deletedSessions = await tx.session.deleteMany({
      where: { userId: owner.id },
    });

    await tx.verification.deleteMany({
      where: { value: owner.id },
    });

    const action =
      mode === "both"
        ? "OWNER_PASSWORD_AND_2FA_RESET"
        : mode === "password"
          ? "OWNER_PASSWORD_RESET"
          : "OWNER_2FA_RESET";

    const auditLog = await tx.auditLog.create({
      data: {
        actorUserId: null,
        entityType: "USER",
        entityId: owner.id,
        action,
        beforeData: {
          twoFactorEnabled: owner.twoFactorEnabled,
        },
        afterData: {
          passwordReset: resetPassword,
          twoFactorReset: resetTwoFactor,
          twoFactorEnabled: resetTwoFactor ? false : owner.twoFactorEnabled,
          sessionsRevoked: deletedSessions.count,
        },
        reason,
      },
      select: { id: true },
    });

    return {
      userId: owner.id,
      email: owner.email,
      sessionsRevoked: deletedSessions.count,
      action,
      auditLogId: auditLog.id,
    };
  });
}
