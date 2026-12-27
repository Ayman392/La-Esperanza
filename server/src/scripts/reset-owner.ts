import { resetModeSchema, resetOwnerAccount } from "../auth/owner-admin.js";
import { disconnectPrisma } from "../db/prisma.js";
import { promptHiddenPassword, promptText } from "./tty-prompt.js";

async function main(): Promise<void> {
  const email = await promptText("Owner email to reset: ");
  const rawMode = (
    await promptText("Reset mode (password / 2fa / both): ")
  ).toLowerCase();

  const modeParsed = resetModeSchema.safeParse(rawMode);
  if (!modeParsed.success) {
    throw new Error("Reset mode must be one of: password, 2fa, both");
  }

  const reason = await promptText("Reason for audit log: ");
  const mode = modeParsed.data;
  const resetPassword = mode === "password" || mode === "both";

  let newPassword: string | undefined;
  if (resetPassword) {
    const entered = await promptHiddenPassword("New password (min 12 chars): ");
    const confirm = await promptHiddenPassword("Confirm new password: ");

    if (entered !== confirm) {
      throw new Error("Passwords do not match");
    }

    newPassword = entered;
  }

  const result = await resetOwnerAccount({
    email,
    mode,
    ...(newPassword !== undefined ? { newPassword } : {}),
    reason,
  });

  console.log(
    `Completed ${result.action} for ${result.email}. Revoked ${result.sessionsRevoked} session(s) and recorded audit log (${result.auditLogId}).`,
  );
}

try {
  await main();
} catch (err) {
  const message = err instanceof Error ? err.message : "Failed to reset owner";
  console.error(`Error: ${message}`);
  process.exitCode = 1;
} finally {
  await disconnectPrisma();
}
