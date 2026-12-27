import { createOwnerAccount } from "../auth/owner-admin.js";
import { disconnectPrisma } from "../db/prisma.js";
import { promptHiddenPassword, promptText } from "./tty-prompt.js";

async function main(): Promise<void> {
  const name = await promptText("Owner full name: ");
  const email = await promptText("Owner email: ");
  const phone = await promptText("Owner phone (optional, 01XXXXXXXXX): ");
  const password = await promptHiddenPassword("Owner password (min 12 chars): ");
  const confirmPassword = await promptHiddenPassword("Confirm password: ");

  if (password !== confirmPassword) {
    throw new Error("Passwords do not match");
  }

  const created = await createOwnerAccount({
    name,
    email,
    phone,
    password,
  });

  console.log(
    `Owner account created for ${created.email} (id: ${created.id}). 2FA setup is required on first login.`,
  );
}

try {
  await main();
} catch (err) {
  const message = err instanceof Error ? err.message : "Failed to create owner";
  console.error(`Error: ${message}`);
  process.exitCode = 1;
} finally {
  await disconnectPrisma();
}
