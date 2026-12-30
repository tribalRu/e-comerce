// Ручной/плановый запуск проверки почты Gmail:
//   bun run mail:sync  (или с --force)
// Читает GMAIL_USER / GMAIL_APP_PASSWORD из окружения (.env).

import { syncMailInbox } from "@/lib/mail-sync";

const force = process.argv.includes("--force");
const result = await syncMailInbox({ force });
console.log(JSON.stringify(result, null, 2));
if (!result.configured) {
  console.error("Почта не настроена: задайте GMAIL_USER и GMAIL_APP_PASSWORD");
  process.exit(2);
}
if (result.error) {
  process.exit(1);
}
