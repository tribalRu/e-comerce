import { describe, expect, it } from "vitest";
import {
  carrierTrackingUrl,
  detectCarrier,
  normalizeTrackNumber,
} from "@/lib/carrier-detection";

describe("определение транспортной компании по трек-номеру", () => {
  it("нормализует пробелы, дефисы и регистр", () => {
    expect(normalizeTrackNumber(" 1z999 aa1 0123-4567 84 ")).toBe("1Z999AA10123456784");
    expect(normalizeTrackNumber("")).toBe("");
  });

  it("распознаёт UPS", () => {
    expect(detectCarrier("1Z999AA10123456784")).toBe("UPS");
    expect(detectCarrier("1z 999 aa1 0123 4567 84")).toBe("UPS");
    expect(detectCarrier("1Z2E24F1YW83447117")).toBe("UPS");
    expect(detectCarrier("1ZY8F7540300494637")).toBe("UPS");
  });

  it("распознаёт USPS", () => {
    expect(detectCarrier("9400111899223197428490")).toBe("USPS");
    expect(detectCarrier("9400 1118 9922 3197 4284 90")).toBe("USPS");
    expect(detectCarrier("EC123456789US")).toBe("USPS");
    expect(detectCarrier("420100119400111899223197428490123")).toBe("USPS");
  });

  it("распознаёт FedEx и DHL", () => {
    expect(detectCarrier("123456789012")).toBe("FedEx");
    expect(detectCarrier("123456789012345")).toBe("FedEx");
    expect(detectCarrier("770123456789012")).toBe("FedEx");
    expect(detectCarrier("540937758243")).toBe("FedEx");
    expect(detectCarrier("12345678901234567890")).toBe("FedEx");
    expect(detectCarrier("1234567890")).toBe("DHL");
    expect(detectCarrier("EC123456789DE")).toBe("DHL");
    expect(detectCarrier("JD014600006198324780")).toBe("DHL");
    expect(detectCarrier("00340012345678901234")).toBe("DHL");
  });

  it("распознаёт собственную доставку Amazon и Walmart", () => {
    expect(detectCarrier("TBA123456789012")).toBe("Amazon Logistics");
    expect(detectCarrier("TBC123456789012")).toBe("Amazon Logistics");
    expect(detectCarrier("TBM123456789012")).toBe("Amazon Logistics");
    expect(detectCarrier("WTRN123456789012345")).toBe("Walmart WFS");
    expect(detectCarrier("TLMD947500002415406")).toBe("Target Local Delivery");
  });

  it("распознаёт OnTrac / LaserShip и Veho", () => {
    expect(detectCarrier("C12345678901234")).toBe("OnTrac");
    expect(detectCarrier("D12345678901234")).toBe("OnTrac");
    expect(detectCarrier("1LS1234567890123")).toBe("OnTrac");
    expect(detectCarrier("C12243947389044")).toBe("OnTrac");
    expect(detectCarrier("C12243949515259")).toBe("OnTrac");
    expect(detectCarrier("VH482917360514")).toBe("Veho");
    expect(detectCarrier("VEHOATL482917360")).toBe("Veho");
  });

  it("распознаёт Evri и Royal Mail", () => {
    expect(detectCarrier("H99AAA9999999999")).toBe("Evri");
    expect(detectCarrier("1234567890123456")).toBe("Evri");
    expect(detectCarrier("EVRI1234567890")).toBe("Evri");
    expect(detectCarrier("AB123456789GB")).toBe("Royal Mail");
  });

  it("не угадывает для неоднозначных или пустых номеров", () => {
    expect(detectCarrier("")).toBeNull();
    expect(detectCarrier("12345")).toBeNull();
    expect(detectCarrier("ABC")).toBeNull();
  });

  it("строит ссылки на официальный трекинг перевозчиков", () => {
    expect(carrierTrackingUrl("UPS", "1Z999AA10123456784")).toBe(
      "https://www.ups.com/track?tracknum=1Z999AA10123456784",
    );
    expect(carrierTrackingUrl("USPS", "9400111899223197428490")).toBe(
      "https://tools.usps.com/go/TrackConfirmAction?tLabels=9400111899223197428490",
    );
    expect(carrierTrackingUrl("Evri", "H99AAA9999999999")).toContain(
      "evri.com/track/parcel/H99AAA9999999999",
    );
    expect(carrierTrackingUrl("Target Local Delivery", "TLMD947500002415406")).toBeNull();
    expect(carrierTrackingUrl("UPS", "")).toBeNull();
  });
});
