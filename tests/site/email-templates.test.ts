import { describe, expect, it } from "vitest";
import { orderEmail, passwordChangedEmail } from "@/lib/email";

describe("почтовые шаблоны", () => {
  it("письмо о заказе: номер, позиции с миниатюрами, сводка и кнопка на конкретный заказ", () => {
    const mail = orderEmail({
      name: "Иван",
      order: {
        id: "cmxulqwiw0000pmdx0gqwb4bx",
        number: "КМ-000123",
        total: 4990,
        status: "new",
        delivery: "courier",
        address: "г. Томск, ул. Ленина, 1",
        payment: "card",
        createdAt: new Date().toISOString(),
      },
      items: [
        {
          name: "Кукла Барби",
          nameOriginal: "Barbie Doll",
          quantity: 2,
          price: 2000,
          image: "https://shop.example/images/a.webp",
        },
        { name: "Домик", quantity: 1, price: 990, image: "" },
      ],
    });
    expect(mail.subject).toContain("КМ-000123");
    expect(mail.html).toContain("Иван");
    expect(mail.html).toContain("Barbie Doll");
    expect(mail.html).toContain("Кукла Барби");
    expect(mail.html).toContain("https://shop.example/images/a.webp");
    expect(mail.html).toContain("Доставка");
    expect(mail.html).toContain("Итого");
    expect(mail.html).toContain("account=order&order=cmxulqwiw0000pmdx0gqwb4bx");
  });

  it("письмо о заказе: «Бесплатно» при нулевой доставке и экранирование названия", () => {
    const mail = orderEmail({
      order: { number: "КМ-1", total: 100, status: "paid" },
      items: [{ name: '<script>alert("x")</script>', quantity: 1, price: 100 }],
    });
    expect(mail.html).toContain("Бесплатно");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&lt;script&gt;");
  });

  it("письмо о смене пароля без кнопки действия", () => {
    const mail = passwordChangedEmail("Иван");
    expect(mail.subject).toBeTruthy();
    expect(mail.html).toContain("Иван");
    expect(mail.html).not.toContain("<a href=");
  });
});
