import { describe, expect, it } from "vitest";
import { orderAddressChangedEmail, orderEmail, passwordChangedEmail } from "@/lib/email";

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

  it("письмо не содержит внутренних адресов: localhost и LAN-IP заменяются публичным", () => {
    const previousPublic = process.env.PUBLIC_SITE_URL;
    const previousAuth = process.env.BETTER_AUTH_URL;
    delete process.env.PUBLIC_SITE_URL;
    process.env.BETTER_AUTH_URL = "http://192.168.1.74:3000";
    try {
      const mail = orderEmail({
        order: { number: "КМ-1", total: 100, status: "new" },
        items: [{ name: "Товар", quantity: 1, price: 100, image: "/images/a.png" }],
      });
      expect(mail.html).not.toContain("192.168");
      expect(mail.html).not.toContain("localhost");
      expect(mail.html).toContain("https://zetashop.top/images/a.png");
    } finally {
      if (previousPublic === undefined) delete process.env.PUBLIC_SITE_URL;
      else process.env.PUBLIC_SITE_URL = previousPublic;
      if (previousAuth === undefined) delete process.env.BETTER_AUTH_URL;
      else process.env.BETTER_AUTH_URL = previousAuth;
    }
  });

  it("письмо о смене доставки: новый способ и адрес самовывоза из системы, без старого адреса", () => {
    const mail = orderAddressChangedEmail({
      name: "Иван",
      order: { id: "o1", number: "Z-100", delivery: "pickup", address: null },
      previousDelivery: "courier",
    });
    expect(mail.subject).toContain("Z-100");
    expect(mail.html).toContain("Способ доставки");
    expect(mail.html).toContain("Самовывоз");
    expect(mail.html).not.toContain("Транспортная компания");
    expect(mail.html).toContain("Самовывоз: Москва, ул. Кукольная, 7");
    expect(mail.html).toContain("account=order&order=o1");
  });

  it("письмо о смене доставки: без строки способа, если он не менялся; адрес экранируется", () => {
    const mail = orderAddressChangedEmail({
      order: { number: "Z-101", delivery: "courier", address: '<b>ул. Мира, 2</b>' },
      previousDelivery: "courier",
    });
    expect(mail.html).not.toContain("Способ доставки");
    expect(mail.html).not.toContain("<b>");
    expect(mail.html).toContain("&lt;b&gt;ул. Мира, 2&lt;/b&gt;");
  });

  it("письмо о смене пароля без кнопки действия", () => {
    const mail = passwordChangedEmail("Иван");
    expect(mail.subject).toBeTruthy();
    expect(mail.html).toContain("Иван");
    expect(mail.html).not.toContain("<a href=");
  });
});
