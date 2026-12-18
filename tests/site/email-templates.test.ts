import { describe, expect, it } from "vitest";
import { orderStatusEmail, passwordChangedEmail } from "@/lib/email";

describe("почтовые шаблоны", () => {
  it("письмо о статусе заказа: номер, статус, сумма и позиции", () => {
    const mail = orderStatusEmail(
      { number: "КМ-000123", total: 4990, status: "shipped" },
      [
        { name: "Кукла Барби", quantity: 2 },
        { name: "Домик", quantity: 1 },
      ],
    );
    expect(mail.subject).toContain("КМ-000123");
    expect(mail.subject).toContain("Отправлен");
    expect(mail.html).toContain("Кукла Барби ×2");
    expect(mail.html).toContain("Домик ×1");
    expect(mail.html).toContain("4");
  });

  it("письмо о смене пароля без кнопки действия", () => {
    const mail = passwordChangedEmail("Иван");
    expect(mail.subject).toBeTruthy();
    expect(mail.html).toContain("Иван");
    expect(mail.html).not.toContain("<a href=");
  });
});
