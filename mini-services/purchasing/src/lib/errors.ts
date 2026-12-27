// Типизированные ошибки доменных сервисов сервиса закупок.
//
// Сервисные функции бросают PurchasingError с HTTP-статусом и кодом;
// роуты внутреннего API отдают его в конверте { error: { code, message } },
// админские роуты — в { error: message } (как в админке orders).

export class PurchasingError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PurchasingError";
    this.status = status;
    this.code = code;
  }
}

export function notFound(code: string, message: string): PurchasingError {
  return new PurchasingError(404, code, message);
}

export function badRequest(code: string, message: string): PurchasingError {
  return new PurchasingError(400, code, message);
}

export function conflict(code: string, message: string): PurchasingError {
  return new PurchasingError(409, code, message);
}
