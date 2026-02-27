// utils/helpers.js
import { v4 as uuidv4 } from 'uuid';

export function generateSlug(title) {
  return title
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function formatDate(date) {
  return new Date(date).toISOString().split('T')[0];
}

export function generateFileName(originalName, extension) {
  const timestamp = Date.now();
  const randomId = uuidv4().substring(0, 8);

  if (originalName) {
    const cleanName = originalName
      .toLowerCase()
      .replace(/[^\w\s-]/g, '')
      .replace(/[\s_-]+/g, '-');

    return `${cleanName}-${timestamp}-${randomId}.${extension}`;
  }

  return `${timestamp}-${randomId}.${extension}`;
}

export function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function retryAsync(fn, retries = 3, delayMs = 1000) {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (error) {
      if (i === retries - 1) throw error;
      await delay(delayMs * (i + 1)); // 指数退避
    }
  }
}