// utils/validators.js
import { DEFAULT_CATEGORY } from '../config.js';

export function validateInput(input) {
  const errors = [];

  if (!input.topic || typeof input.topic !== 'string' || input.topic.trim().length === 0) {
    errors.push('话题 (topic) 是必需的，且必须是非空字符串');
  }

  if (input.category && typeof input.category !== 'string') {
    errors.push('分类 (category) 必须是字符串');
  }

  if (input.content && typeof input.content !== 'string') {
    errors.push('内容 (content) 必须是字符串');
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

export function validateImageUrl(url) {
  try {
    new URL(url);
    return true;
  } catch (e) {
    return false;
  }
}

export function sanitizeCategory(category) {
  if (!category || typeof category !== 'string') {
    return DEFAULT_CATEGORY;
  }

  // 只允许字母、数字、连字符和下划线
  return category.replace(/[^a-zA-Z0-9_-]/g, '').toLowerCase() || DEFAULT_CATEGORY;
}