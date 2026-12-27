import { describe, expect, it } from "vitest";
import {
  US_STATES,
  normalizeUsStateValue,
  usStateCode,
  usStateLabel,
} from "@/lib/us-states";

describe("справочник штатов США", () => {
  it("содержит 50 штатов и округ Колумбия", () => {
    expect(US_STATES).toHaveLength(51);
    expect(US_STATES.find((state) => state.code === "DE")?.label).toBe("Delaware (DE)");
    expect(US_STATES.find((state) => state.code === "DC")?.label).toBe(
      "District of Columbia (DC)",
    );
  });

  it("распознаёт код из подписи, кода, ISO и названия", () => {
    expect(usStateCode("Delaware (DE)")).toBe("DE");
    expect(usStateCode("de")).toBe("DE");
    expect(usStateCode("Delaware")).toBe("DE");
    expect(usStateCode("US-CA")).toBe("CA");
    expect(usStateCode("Ontario")).toBe("");
  });

  it("нормализует известные значения и не трогает незнакомые", () => {
    expect(normalizeUsStateValue("DE")).toBe("Delaware (DE)");
    expect(normalizeUsStateValue("california")).toBe("California (CA)");
    expect(normalizeUsStateValue("Delaware (DE)")).toBe("Delaware (DE)");
    expect(normalizeUsStateValue("Ontario")).toBe("Ontario");
    expect(normalizeUsStateValue("")).toBe("");
  });

  it("собирает подпись штата из названия и кода внешнего сервиса", () => {
    expect(usStateLabel("California", "CA")).toBe("California (CA)");
    expect(usStateLabel("New York")).toBe("New York (NY)");
    expect(usStateLabel("Some Region", "XX")).toBe("Some Region (XX)");
    expect(usStateLabel("Some Region")).toBe("Some Region");
  });
});
