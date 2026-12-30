import { describe, expect, it } from "vitest";
import { parseRetailerMail } from "@/lib/mail-parsing";

const date = new Date("2026-12-17T18:18:32.000Z");

describe("разбор писем магазинов о доставке", () => {
  it("Amazon: отправлено, доставлено; stepper в теле не путается с «в пути»", () => {
    const shipped = parseRetailerMail({
      from: '"Amazon.com" <shipment-tracking@amazon.com>',
      subject: "Shipped 2 items: Ballet Dolls",
      text: "Your package was shipped! Ordered Shipped Out for delivery Delivered Arriving tomorrow 2 Ballet Dolls Order # 114-7965226-2407456 Track package",
      date,
    });
    expect(shipped).toMatchObject({
      retailer: "amazon",
      orderNumber: "114-7965226-2407456",
      trackingNumber: "",
      status: "shipped",
    });

    const delivered = parseRetailerMail({
      from: '"Amazon.com" <order-update@amazon.com>',
      subject: "Delivered 2 items: Ballet Dolls",
      text: "Maksym, your package was delivered! Delivered today Order # 114-7965226-2407456 Track package",
      date,
    });
    expect(delivered).toMatchObject({
      retailer: "amazon",
      orderNumber: "114-7965226-2407456",
      status: "delivered",
      occurredAt: date,
    });
  });

  it("Walmart: shipped с трек-номером FedEx и «Track your package»", () => {
    const fedex = parseRetailerMail({
      from: '"Walmart.com" <help@walmart.com>',
      subject: "Shipped: KPop Demon Hunters HUN... and 1 other item",
      text: "Your package should arrive by Fri, Sep 18 Order number: 2000154-67118782 Your package shipped, Maksim! 2 items Sold and shipped by Walmart Fedex tracking number 877368406566",
      date,
    });
    expect(fedex).toMatchObject({
      retailer: "walmart",
      orderNumber: "2000154-67118782",
      trackingNumber: "877368406566",
      carrier: "FedEx",
      status: "shipped",
    });

    const trackYour = parseRetailerMail({
      from: '"Walmart.com" <help@walmart.com>',
      subject: "Shipped: KPop Demon Hunters HUN...",
      text: "Order number: 2000154-67118782 Your package shipped! Track your package: 55562908091339765531",
      date,
    });
    expect(trackYour?.trackingNumber).toBe("55562908091339765531");
    expect(trackYour?.carrier).toBe("FedEx");
  });

  it("Walmart: arrived и out for delivery", () => {
    const arrived = parseRetailerMail({
      from: '"Walmart.com" <help@walmart.com>',
      subject: "Arrived: Your KPop Demon Hunters HUN...",
      text: "Order #2000154-67118782 Your package arrived, Maksim! Your delivery was completed at 5:57pm on Fri, Sep 18.",
      date,
    });
    expect(arrived).toMatchObject({ status: "delivered", orderNumber: "2000154-67118782" });

    const outForDelivery = parseRetailerMail({
      from: '"Walmart.com" <help@walmart.com>',
      subject: "Your package should arrive by 5:59pm📦",
      text: "",
      html: "<p>Out for delivery: KPop Demon Hunters HUN... Order number: 2000154-67118782 Your delivery is on the way, Maksim!</p>",
      date,
    });
    expect(outForDelivery).toMatchObject({
      status: "out_for_delivery",
      orderNumber: "2000154-67118782",
    });
  });

  it("Target: about to ship с трек-номером UPS, arrives today, arrived", () => {
    const preparing = parseRetailerMail({
      from: '"Target" <orders@oe.target.com>',
      subject: "Get ready for something special! An item from order #102003960407640 is about to ship.",
      text: "Order #102003960407640 Maksym, we're getting ready to ship your order Your shipping label has been created. Shipping Delivers to: Maksim United Parcel Service Tracking # 1ZY8F689YW00768422",
      date,
    });
    expect(preparing).toMatchObject({
      retailer: "target",
      orderNumber: "102003960407640",
      trackingNumber: "1ZY8F689YW00768422",
      carrier: "UPS",
      status: "shipped",
    });

    const outForDelivery = parseRetailerMail({
      from: '"Target" <orders@oe.target.com>',
      subject: "Your order arrives today! Order #102003960407640",
      text: "Order #102003960407640 Maksym, your order arrives today! Good news — your order is out for delivery and will arrive today!",
      date,
    });
    expect(outForDelivery).toMatchObject({
      status: "out_for_delivery",
      orderNumber: "102003960407640",
    });

    const delivered = parseRetailerMail({
      from: '"Target" <orders@oe.target.com>',
      subject: "An item has arrived from order #102003960407640!",
      text: "Order #102003960407640 Maksym, an item from your order has arrived Delivered December 3, 2026 Delivered on Thu, Dec 3, 2026",
      date,
    });
    expect(delivered).toMatchObject({ status: "delivered", orderNumber: "102003960407640" });
  });

  it("игнорирует подтверждения заказа и маркетинг", () => {
    expect(
      parseRetailerMail({
        from: '"Target" <orders@oe1.target.com>',
        subject: "Thanks for shopping with us! Here's your order #:102003960407640.",
        text: "Order #102003960407640 Thanks for your order, Maksym! We'll send you an email when tracking info is available.",
        date,
      }),
    ).toBeNull();

    expect(
      parseRetailerMail({
        from: '"Amazon.com" <store-news@amazon.com>',
        subject: "Prime Day deals are here",
        text: "Shop great offers and save on top products.",
        date,
      }),
    ).toBeNull();

    expect(
      parseRetailerMail({
        from: "unrelated@example.com",
        subject: "Shipped: something",
        text: "Order # 123-4567890-1234567",
        date,
      }),
    ).toBeNull();
  });

  it("декодирует HTML-сущности и скрытые символы", () => {
    const parsed = parseRetailerMail({
      from: '"Walmart.com" <help@walmart.com>',
      subject: "Shipped: KPop Demon Hunters HUN...",
      text: "",
      html: "<p>Order number:&#8199;2000154-67118782&nbsp;Your package shipped&zwnj;! Fedex tracking number&#847; 877368406566</p>",
      date,
    });
    expect(parsed?.orderNumber).toBe("2000154-67118782");
    expect(parsed?.trackingNumber).toBe("877368406566");
  });

  it("разбирает пересланные письма Gmail с заголовками оригинала", () => {
    const arrived = parseRetailerMail({
      from: '"Maksim Beletskii" <pandorafortribal@gmail.com>',
      subject: "Fwd: Arrived: Your KPop Demon Hunters HUN...",
      text: [
        "---------- Forwarded message ---------",
        "От: Walmart.com <help@walmart.com>",
        "Date: пт, 18 сент. 2026 г. в 16:02",
        "Subject: Arrived: Your KPop Demon Hunters HUN...",
        "To: <pandora.for.tribal@gmail.com>",
        "",
        "Your package has arrived!",
        "Order #2000154-67118782 Your package arrived, Maksim!",
        "Your delivery was completed at 5:57pm on Fri, Sep 18.",
      ].join("\n"),
      date: new Date("2026-12-30T19:56:22.000Z"),
    });
    expect(arrived).toMatchObject({
      retailer: "walmart",
      status: "delivered",
      orderNumber: "2000154-67118782",
    });
    expect(arrived?.occurredAt.toISOString()).toBe("2026-09-18T16:02:00.000Z");

    const shipped = parseRetailerMail({
      from: '"Maksim Beletskiy" <pandorafortribal@gmail.com>',
      subject: "Shipped: KPop Demon Hunters HUN... and 1 other item",
      text: [
        "-------- Перенаправленное сообщение --------",
        "Тема: \tShipped: KPop Demon Hunters HUN... and 1 other item",
        "Дата: \tFri, 18 Sep 2026 01:50:08 +0000 (UTC)",
        "От: \tWalmart.com <help@walmart.com>",
        "",
        "Your package shipped, Maksim! Order number: 2000154-67118782",
        "Fedex tracking number 877368406566",
      ].join("\n"),
      date: new Date("2026-12-30T19:51:04.000Z"),
    });
    expect(shipped).toMatchObject({
      retailer: "walmart",
      status: "shipped",
      trackingNumber: "877368406566",
      carrier: "FedEx",
    });
    expect(shipped?.occurredAt.toISOString()).toBe("2026-09-18T01:50:08.000Z");
  });

  it("определяет Target в пересылке без блока заголовков по содержимому", () => {
    const parsed = parseRetailerMail({
      from: '"Maksim Beletskiy" <pandorafortribal@gmail.com>',
      subject:
        "Get ready for something special! An item from order #102004026005634 is about to ship.",
      text: [
        "Your tracking number is included in this email.",
        "Logo <https://click.oe.target.com/?qs=AAA>",
        "Order #102004026005634 <https://click.oe.target.com/?qs=BBB>",
        "Maksym, we're getting ready to ship part of your order",
        "Your shipping label has been created.",
        "Tracking # C12243958305609",
      ].join("\n"),
      date: new Date("2026-12-30T19:54:17.000Z"),
    });
    expect(parsed).toMatchObject({
      retailer: "target",
      status: "shipped",
      orderNumber: "102004026005634",
      trackingNumber: "C12243958305609",
      carrier: "OnTrac",
    });
  });
});
