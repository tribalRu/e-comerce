/**
 * Типизированные ошибки модуля импорта.
 * Позволяют отличать ожидаемые сбои (окружение, хранилище) от неожиданных.
 */
export class ImporterError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** Невалидное или неполное окружение. */
export class EnvValidationError extends ImporterError {}

/** Ошибка чтения/записи хранилища изображений. */
export class StorageError extends ImporterError {}
