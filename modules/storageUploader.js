// modules/storageUploader.js
import { getSupabaseClient } from '../utils/supabaseClient.js';
import { ALLOWED_IMAGE_TYPES, MAX_FILE_SIZE } from '../config.js';
import { generateFileName } from '../utils/helpers.js';
import { validateImageUrl } from '../utils/validators.js';

/**
 * 上传图片到 Supabase Storage
 * @param {Array<string>} imageUrls - 图片 URL 数组
 * @param {Object} context - 上下文对象
 * @returns {Promise<Object>} 包含封面和图片数组的对象
 */
export async function uploadImages(imageUrls, context = {}) {
  if (!Array.isArray(imageUrls) || imageUrls.length === 0) {
    throw new Error('必须提供至少一张图片的 URL 数组');
  }

  const supabase = getSupabaseClient();
  const bucketName = context.storageBucket || 'blog-images';

  const results = {
    cover: null,
    images: []
  };

  try {
    // 创建存储桶（如果不存在）
    await createStorageBucketIfNotExists(supabase, bucketName);

    // 并行上传所有图片
    const uploadPromises = imageUrls.map(async (imageUrl, index) => {
      if (!validateImageUrl(imageUrl)) {
        throw new Error(`无效的图片 URL: ${imageUrl}`);
      }

      const blob = await downloadAndProcessImage(imageUrl);
      const fileName = generateFileName(`blog-image-${index}`, getFileExtension(imageUrl));

      const { data, error } = await supabase
        .storage
        .from(bucketName)
        .upload(fileName, blob, {
          cacheControl: '3600',
          upsert: false
        });

      if (error) {
        throw new Error(`上传图片失败 (${imageUrl}): ${error.message}`);
      }

      // 获取公开 URL
      const { data: publicData } = supabase
        .storage
        .from(bucketName)
        .getPublicUrl(fileName);

      return {
        originalUrl: imageUrl,
        fileName,
        publicUrl: publicData.publicUrl,
        isCover: index === 0 // 第一张作为封面
      };
    });

    const uploadResults = await Promise.all(uploadPromises);

    // 设置第一张为封面
    if (uploadResults.length > 0) {
      results.cover = uploadResults[0].publicUrl;
      results.images = uploadResults.map(item => item.publicUrl);
    }

    return results;
  } catch (error) {
    console.error('图片上传失败:', error);
    throw new Error(`图片上传失败: ${error.message}`);
  }
}

/**
 * 下载并处理图片
 * @param {string} imageUrl - 图片 URL
 * @returns {Promise<Buffer>} 处理后的图片数据
 */
async function downloadAndProcessImage(imageUrl) {
  try {
    const response = await fetch(imageUrl);
    if (!response.ok) {
      throw new Error(`下载图片失败: ${response.status} ${response.statusText}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // 验证文件大小
    if (buffer.length > MAX_FILE_SIZE) {
      throw new Error(`图片文件过大: ${buffer.length} bytes (最大: ${MAX_FILE_SIZE})`);
    }

    // 验证文件类型
    const contentType = response.headers.get('content-type');
    if (!ALLOWED_IMAGE_TYPES.includes(contentType)) {
      throw new Error(`不允许的图片类型: ${contentType}. 支持的类型: ${ALLOWED_IMAGE_TYPES.join(', ')}`);
    }

    return buffer;
  } catch (error) {
    console.error('下载处理图片失败:', error);
    throw error;
  }
}

/**
 * 从文件路径上传图片
 * @param {Array<string>} filePaths - 本地文件路径数组
 * @param {Object} context - 上下文对象
 * @returns {Promise<Object>} 包含封面和图片数组的对象
 */
export async function uploadLocalImages(filePaths, context = {}) {
  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    throw new Error('必须提供至少一个文件路径');
  }

  const supabase = getSupabaseClient();
  const bucketName = context.storageBucket || 'blog-images';

  const results = {
    cover: null,
    images: []
  };

  try {
    await createStorageBucketIfNotExists(supabase, bucketName);

    const uploadPromises = filePaths.map(async (filePath, index) => {
      const fs = await import('fs');
      const path = await import('path');

      const fullPath = path.resolve(filePath);
      if (!fs.existsSync(fullPath)) {
        throw new Error(`文件不存在: ${fullPath}`);
      }

      const stats = fs.statSync(fullPath);
      if (stats.size > MAX_FILE_SIZE) {
        throw new Error(`文件太大: ${stats.size} bytes (最大: ${MAX_FILE_SIZE})`);
      }

      // 验证文件类型
      const ext = path.extname(fullPath).toLowerCase().slice(1);
      const mimeType = getMimeTypeFromExtension(ext);

      if (!ALLOWED_IMAGE_TYPES.includes(mimeType)) {
        throw new Error(`不允许的文件类型: ${mimeType}`);
      }

      const buffer = fs.readFileSync(fullPath);
      const fileName = generateFileName(path.basename(fullPath, `.${ext}`), ext);

      const { data, error } = await supabase
        .storage
        .from(bucketName)
        .upload(fileName, buffer, {
          cacheControl: '3600',
          upsert: false
        });

      if (error) {
        throw new Error(`上传图片失败 (${filePath}): ${error.message}`);
      }

      const { data: publicData } = supabase
        .storage
        .from(bucketName)
        .getPublicUrl(fileName);

      return {
        originalPath: filePath,
        fileName,
        publicUrl: publicData.publicUrl,
        isCover: index === 0
      };
    });

    const uploadResults = await Promise.all(uploadPromises);

    if (uploadResults.length > 0) {
      results.cover = uploadResults[0].publicUrl;
      results.images = uploadResults.map(item => item.publicUrl);
    }

    return results;
  } catch (error) {
    console.error('本地图片上传失败:', error);
    throw new Error(`本地图片上传失败: ${error.message}`);
  }
}

/**
 * 创建存储桶（如果不存在）
 * @param {Object} supabase - Supabase 客户端
 * @param {string} bucketName - 存储桶名称
 */
async function createStorageBucketIfNotExists(supabase, bucketName) {
  try {
    const { data, error } = await supabase
      .storage
      .createBucket(bucketName, {
        public: true,
        fileSizeLimit: MAX_FILE_SIZE,
        allowedMimeTypes: ALLOWED_IMAGE_TYPES
      });

    if (error && error.code !== 'DUPLICATE') {
      // 如果不是重复创建错误，则抛出异常
      if (error.code !== '425') { // 425 表示正在处理中，可以忽略
        console.warn(`创建存储桶失败: ${error.message} (code: ${error.code})`);
      }
    }
  } catch (error) {
    console.warn(`检查或创建存储桶时出错: ${error.message}`);
  }
}

/**
 * 从 URL 获取文件扩展名
 * @param {string} url - 图片 URL
 * @returns {string} 文件扩展名
 */
function getFileExtension(url) {
  try {
    const parsedUrl = new URL(url);
    const pathname = parsedUrl.pathname;
    const ext = pathname.split('.').pop().toLowerCase();

    if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
      return ext;
    }
    return 'jpg'; // 默认返回 jpg
  } catch (error) {
    return 'jpg'; // URL 无效时默认返回 jpg
  }
}

/**
 * 根据扩展名获取 MIME 类型
 * @param {string} ext - 文件扩展名
 * @returns {string} MIME 类型
 */
function getMimeTypeFromExtension(ext) {
  const mimeTypes = {
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'png': 'image/png',
    'webp': 'image/webp'
  };

  return mimeTypes[ext.toLowerCase()] || 'image/jpeg';
}