export class LocalHttpError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "LocalHttpError";
    this.status = status;
  }
}

export function notFound(entity = "Not found"): never {
  throw new LocalHttpError(entity, 404);
}

export function badRequest(message: string): never {
  throw new LocalHttpError(message, 400);
}
