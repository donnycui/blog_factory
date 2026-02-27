// config.js
export const SUPABASE_URL = process.env.SUPABASE_URL || '';
export const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';
export const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
export const IMAGE_GENERATION_MODEL = process.env.IMAGE_GENERATION_MODEL || 'dall-e-3';
export const DEFAULT_CATEGORY = 'ai';

// 文件大小限制 (例如：5MB)
export const MAX_FILE_SIZE = 5 * 1024 * 1024;

// 允许的文件类型
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// 数据库表名
export const POSTS_TABLE = 'posts';
export const IMAGES_TABLE = 'images';