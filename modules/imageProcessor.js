// modules/imageProcessor.js
import OpenAI from 'openai';
import { IMAGE_GENERATION_MODEL, OPENAI_API_KEY } from '../config.js';
import { generateFileName } from '../utils/helpers.js';
import { getSupabaseClient } from '../utils/supabaseClient.js';

const openai = OPENAI_API_KEY ? new OpenAI({ apiKey: OPENAI_API_KEY }) : null;

/**
 * 生成博客相关的图片
 * @param {string} title - 博客标题
 * @param {Object} context - 上下文对象
 * @returns {Promise<Array>} 图片 URL 数组
 */
export async function generateImages(title, context = {}) {
  if (!title || typeof title !== 'string') {
    throw new Error('标题 (title) 是必需的，且必须是字符串');
  }

  const { coverPrompt, imageCount = 1 } = context;

  // 如果有预设的图片，直接返回
  if (context.existingImages && Array.isArray(context.existingImages)) {
    return context.existingImages;
  }

  // 如果没有 OpenAI API 密钥，返回占位图片
  if (!openai) {
    return Array(imageCount).fill(null).map((_, i) =>
      `https://via.placeholder.com/800x400?text=${encodeURIComponent(`Cover Image ${i+1}`)}`
    );
  }

  try {
    // 生成封面图提示
    const coverDescription = coverPrompt || `Professional blog cover image for "${title}", modern design, relevant to the topic`;

    // 生成图片
    const imageResponse = await openai.images.generate({
      model: IMAGE_GENERATION_MODEL,
      prompt: coverDescription,
      n: Math.max(1, Math.min(imageCount, 5)), // 限制在 1-5 张之间
      size: "1024x1024",
      quality: "standard",
      response_format: "url"
    });

    return imageResponse.data.map(img => img.url);
  } catch (error) {
    console.error('图片生成失败:', error);
    throw new Error(`图片生成失败: ${error.message}`);
  }
}

/**
 * 下载图片并转换为 Blob
 * @param {string} imageUrl - 图片 URL
 * @returns {Promise<Blob>} 图片 Blob
 */
export async function downloadImageAsBlob(imageUrl) {
  try {
    const response = await fetch(imageUrl);
    if (!response.ok) {
      throw new Error(`下载图片失败: ${response.status} ${response.statusText}`);
    }

    const buffer = await response.arrayBuffer();
    const contentType = response.headers.get('content-type') || 'image/jpeg';

    // 在 Node.js 环境中，我们需要使用 Buffer
    return Buffer.from(buffer);
  } catch (error) {
    console.error('下载图片失败:', error);
    throw new Error(`下载图片失败: ${error.message}`);
  }
}

/**
 * 从本地文件获取图片 Blob
 * @param {string} filePath - 本地文件路径
 * @returns {Promise<Blob>} 图片 Blob
 */
export async function getImageFromLocalPath(filePath) {
  const fs = await import('fs');
  const path = await import('path');

  const fullPath = path.resolve(filePath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`文件不存在: ${fullPath}`);
  }

  const stats = fs.statSync(fullPath);
  if (stats.size > 10 * 1024 * 1024) { // 10MB 限制
    throw new Error('文件太大，最大支持 10MB');
  }

  const buffer = fs.readFileSync(fullPath);
  return buffer;
}

/**
 * 上传图片到 Supabase Storage（导出此函数以供 index.js 使用）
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
        fileSizeLimit: 50 * 1024 * 1024, // 50MB
        allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp']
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
 * 验证图片 URL
 * @param {string} url - 图片 URL
 * @returns {boolean} 是否为有效 URL
 */
function validateImageUrl(url) {
  try {
    new URL(url);
    return true;
  } catch (e) {
    return false;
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
    if (buffer.length > 10 * 1024 * 1024) { // 10MB 限制
      throw new Error(`图片文件过大: ${buffer.length} bytes (最大: 10MB)`);
    }

    // 验证文件类型
    const contentType = response.headers.get('content-type');
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];

    if (!allowedTypes.includes(contentType)) {
      throw new Error(`不允许的图片类型: ${contentType}. 支持的类型: ${allowedTypes.join(', ')}`);
    }

    return buffer;
  } catch (error) {
    console.error('下载处理图片失败:', error);
    throw error;
  }
}