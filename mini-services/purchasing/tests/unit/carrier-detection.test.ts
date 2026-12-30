import { describe, expect, it } from "vitest";
import { detectCarrier, normalizeTrackNumber } from "@/lib/carrier-detection";

describe("определение транспортной компании по трек-номеру", () => {
  it("нормализует пробелы, дефисы и регистр", () => {
    expect(normalizeTrackNumber(" 1z999 aa1 0123-4567 84 ")).toBe("1Z999AA10123456784");
    expect(normalizeTrackNumber("")).toBe("");
  });

  it("распознаёт UPS", () => {
    expect(detectCarrier("1Z999AA10123456784")).toBe("UPS");
    expect(detectCarrier("1z 999 aa1 0123 4567 84")).toBe("UPS");
  });

  it("распознаёт USPS", () => {
    expect(detectCarrier("9400111899223197428490")).toBe("USPS");
    expect(detectCarrier("9400 1118 9922 3197 4284 90")).toBe("USPS");
    expect(detectCarrier("EC123456789US")).toBe("USPS");
  });

  it("распознаёт FedEx и DHL", () => {
    expect(detectCarrier("123456789012")).toBe("FedEx");
    expect(detectCarrier("123456789012345")).toBe("FedEx");
    expect(detectCarrier("12345678901234567890")).toBe("FedEx");
    expect(detectCarrier("1234567890")).toBe("DHL");
    expect(detectCarrier("EC123456789DE")).toBe("DHL");
    expect(detectCarrier("JD014600006198324780")).toBe("DHL");
  });

  it("распознаёт Amazon Logistics и OnTrac", () => {
    expect(detectCarrier("TBA123456789012")).toBe("Amazon Logistics");
    expect(detectCarrier("C12345678901234")).toBe("OnTrac");
  });

  it("не угадывает для неоднозначных или пустых номеров", () => {
    expect(detectCarrier("")).toBeNull();
    expect(detectCarrier("12345")).toBeNull();
    expect(detectCarrier("ABC")).toBeNull();
  });
});
