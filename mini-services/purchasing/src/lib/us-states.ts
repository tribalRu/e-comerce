// Штаты США для выпадающего списка и разбора значения поля «Штат / регион».
// Значение хранится в привычном виде: «Delaware (DE)».

export interface UsState {
  code: string;
  name: string;
  label: string;
}

const RAW_STATES =
  "AL:Alabama,AK:Alaska,AZ:Arizona,AR:Arkansas,CA:California,CO:Colorado,CT:Connecticut," +
  "DE:Delaware,FL:Florida,GA:Georgia,HI:Hawaii,ID:Idaho,IL:Illinois,IN:Indiana,IA:Iowa," +
  "KS:Kansas,KY:Kentucky,LA:Louisiana,ME:Maine,MD:Maryland,MA:Massachusetts,MI:Michigan," +
  "MN:Minnesota,MS:Mississippi,MO:Missouri,MT:Montana,NE:Nebraska,NV:Nevada,NH:New Hampshire," +
  "NJ:New Jersey,NM:New Mexico,NY:New York,NC:North Carolina,ND:North Dakota,OH:Ohio," +
  "OK:Oklahoma,OR:Oregon,PA:Pennsylvania,RI:Rhode Island,SC:South Carolina,SD:South Dakota," +
  "TN:Tennessee,TX:Texas,UT:Utah,VT:Vermont,VA:Virginia,WA:Washington,WV:West Virginia," +
  "WI:Wisconsin,WY:Wyoming,DC:District of Columbia";

export const US_STATES: UsState[] = RAW_STATES.split(",").map((pair) => {
  const [code, name] = pair.split(":");
  return { code, name, label: `${name} (${code})` };
});

const STATE_BY_CODE = new Map(US_STATES.map((state) => [state.code, state]));
const STATE_BY_NAME = new Map(US_STATES.map((state) => [state.name.toLowerCase(), state]));

/** Код штата из «Delaware (DE)», «DE», «US-DE» или названия; пусто — не распознан. */
export function usStateCode(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const paren = /\(([A-Za-z]{2})\)\s*$/.exec(trimmed);
  if (paren) {
    const code = paren[1].toUpperCase();
    if (STATE_BY_CODE.has(code)) return code;
  }
  const iso = /^US-([A-Za-z]{2})$/i.exec(trimmed);
  if (iso) {
    const code = iso[1].toUpperCase();
    if (STATE_BY_CODE.has(code)) return code;
  }
  if (/^[A-Za-z]{2}$/.test(trimmed)) {
    const code = trimmed.toUpperCase();
    if (STATE_BY_CODE.has(code)) return code;
  }
  const byName = STATE_BY_NAME.get(trimmed.toLowerCase());
  return byName?.code ?? "";
}

/** Привести известное значение к виду «Название (КОД)»; незнакомое вернуть как есть. */
export function normalizeUsStateValue(value: string): string {
  const code = usStateCode(value);
  if (code) return STATE_BY_CODE.get(code)?.label ?? value;
  return value.trim();
}

/** Подпись штата по названию/коду из внешнего сервиса (Photon/Nominatim). */
export function usStateLabel(name: string, code?: string): string {
  const normalizedCode = (code ?? "").toUpperCase() || usStateCode(name);
  const state = normalizedCode ? STATE_BY_CODE.get(normalizedCode) : undefined;
  if (state) return state.label;
  const byName = STATE_BY_NAME.get(name.trim().toLowerCase());
  if (byName) return byName.label;
  if (normalizedCode) return name.trim() ? `${name.trim()} (${normalizedCode})` : normalizedCode;
  return name.trim();
}
