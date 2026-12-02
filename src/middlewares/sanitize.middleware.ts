import { Request, Response, NextFunction } from 'express';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Làm sạch đệ quy tại chỗ (in-place) để loại bỏ toán tử MongoDB ($gt, $ne, ...)
 * và khóa gây ô nhiễm nguyên mẫu (Prototype Pollution) khỏi dữ liệu đầu vào
 */
const sanitizeObjectInPlace = (target: unknown): void => {
  if (!target || typeof target !== 'object') return;

  if (Array.isArray(target)) {
    for (const item of target) {
      sanitizeObjectInPlace(item);
    }
    return;
  }

  const record = target as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key.startsWith('$') || key.includes('.') || DANGEROUS_KEYS.has(key)) {
      delete record[key];
      continue;
    }
    const val = record[key];
    if (val && typeof val === 'object') {
      sanitizeObjectInPlace(val);
    }
  }
};

export const noSqlSanitizer = (
  req: Request,
  _res: Response,
  next: NextFunction
): void => {
  if (req.body && typeof req.body === 'object') {
    sanitizeObjectInPlace(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    sanitizeObjectInPlace(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    sanitizeObjectInPlace(req.params);
  }
  next();
};
