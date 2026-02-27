// modules/syncHandler.js
import { saveToDatabase } from './databaseHandler.js';
import { uploadLocalImages } from './storageUploader.js';
import { generateContent } from './contentGenerator.js';
import { generateImages, uploadImages } from './imageProcessor.js';

/**
 * 从 GitHub 仓库同步博客到 Supabase
 * @param {Object} syncConfig - 同步配置
 * @param {string} syncConfig.repoPath - 本地仓库路径
 * @param {Array} syncConfig.markdownFiles - Markdown 文件列表
 * @param {Object} context - 上下文对象
 * @returns {Promise<Array>} 同步结果
 */
export async function syncFromGitHub(syncConfig, context = {}) {
  const { repoPath, markdownFiles } = syncConfig;

  if (!markdownFiles || !Array.isArray(markdownFiles)) {
    throw new Error('必须提供 markdownFiles 数组');
  }

  const results = [];

  for (const file of markdownFiles) {
    try {
      const filePath = `${repoPath}/${file}`;

      // 读取本地 Markdown 文件
      const fs = await import('fs');
      if (!fs.existsSync(filePath)) {
        console.warn(`文件不存在: ${filePath}`);
        results.push({ file, status: 'skipped', reason: 'file_not_found' });
        continue;
      }

      const content = fs.readFileSync(filePath, 'utf8');

      // 解析 Markdown 内容
      const parsedContent = await parseMarkdownFile(content, filePath);

      // 处理图片
      let images = [];
      let coverUrl = null;

      // 检查 Markdown 中是否包含本地图片引用
      const localImages = extractLocalImages(content, filePath);

      if (localImages.length > 0) {
        // 上传本地图片到 Supabase Storage
        const uploadResult = await uploadLocalImages(localImages, context);
        images = uploadResult.images;
        coverUrl = uploadResult.cover;
      } else {
        // 如果没有本地图片，生成 AI 图片
        const generatedImages = await generateImages(parsedContent.title, context);
        const uploadResult = await uploadImages(generatedImages, context);
        images = uploadResult.images;
        coverUrl = uploadResult.cover;
      }

      // 用处理后的图片 URL 替换 Markdown 中的本地图片链接
      let processedContent = content;
      if (localImages.length > 0) {
        localImages.forEach((localPath, index) => {
          if (images[index]) {
            processedContent = processedContent.replace(
              new RegExp(localPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
              images[index]
            );
          }
        });
      }

      // 保存到数据库
      const postRecord = await saveToDatabase({
        ...parsedContent,
        content: processedContent,
        cover_url: coverUrl,
        images: images,
        source: 'github_sync', // 标记来源
        status: 'pending_review' // 待审核状态
      }, context);

      results.push({
        file,
        status: 'success',
        postId: postRecord.id,
        title: parsedContent.title
      });

    } catch (error) {
      console.error(`处理文件 ${file} 时出错:`, error);
      results.push({
        file,
        status: 'error',
        error: error.message
      });
    }
  }

  return results;
}

/**
 * 解析 Markdown 文件，提取元数据
 * @param {string} content - Markdown 内容
 * @param {string} filePath - 文件路径
 * @returns {Promise<Object>} 解析后的元数据
 */
async function parseMarkdownFile(content, filePath) {
  const path = await import('path');

  // 提取 frontmatter（如果有的话）
  let title = '';
  let excerpt = '';
  let tags = [];
  let category = 'uncategorized';

  // 尝试解析 YAML frontmatter
  const frontmatterRegex = /^---\s*\n([\s\S]*?)\n?---\s*\n/;
  const frontmatterMatch = content.match(frontmatterRegex);

  if (frontmatterMatch) {
    const frontmatter = frontmatterMatch[1];
    const parsedFrontmatter = parseYaml(frontmatter);

    title = parsedFrontmatter.title || parsedFrontmatter.name || '';
    category = parsedFrontmatter.category || parsedFrontmatter.tags?.[0] || 'uncategorized';
    tags = parsedFrontmatter.tags || [];
    excerpt = parsedFrontmatter.excerpt || parsedFrontmatter.description || '';
  }

  // 如果没有从 frontmatter 获取到标题，从 Markdown 内容中提取
  if (!title) {
    const titleMatch = content.match(/^#\s+(.+)$/m);
    if (titleMatch) {
      title = titleMatch[1];
    } else {
      // 使用文件名作为标题
      title = path.basename(filePath, '.md').replace(/[-_]/g, ' ');
    }
  }

  // 如果没有摘要，提取内容前几行
  if (!excerpt) {
    const contentWithoutFrontmatter = content.replace(frontmatterRegex, '');
    const lines = contentWithoutFrontmatter.split('\n').filter(line =>
      line.trim() && !line.startsWith('#') && line.length < 100
    );
    excerpt = lines.slice(0, 3).join(' ').substring(0, 150) + '...';
  }

  return {
    title: title.trim(),
    excerpt: excerpt.trim(),
    category: category,
    tags: tags,
    meta_description: excerpt
  };
}

/**
 * 简单的 YAML 解析器（用于 frontmatter）
 * @param {string} yamlStr - YAML 字符串
 * @returns {Object} 解析后的对象
 */
function parseYaml(yamlStr) {
  const result = {};

  const lines = yamlStr.split('\n');
  for (const line of lines) {
    const colonIndex = line.indexOf(':');
    if (colonIndex > 0) {
      const key = line.substring(0, colonIndex).trim();
      let value = line.substring(colonIndex + 1).trim();

      // 简单处理数组（如 tags: [tag1, tag2] 或 tags:）
      if (value.startsWith('[') && value.endsWith(']')) {
        value = value.substring(1, value.length - 1).split(',').map(v => v.trim());
      } else if (value.startsWith('- ')) {
        // 处理多行数组
        value = [value.substring(2).trim()];
      }

      result[key] = value;
    }
  }

  return result;
}

/**
 * 提取 Markdown 中的本地图片链接
 * @param {string} content - Markdown 内容
 * @param {string} filePath - 当前文件路径
 * @returns {Array} 本地图片路径数组
 */
function extractLocalImages(content, filePath) {
  const path = require('path');

  // 匹配 Markdown 图片语法: ![alt text](./path/to/image.jpg)
  const imageRegex = /!\[([^\]]*)\]\(([^)]+)\)/g;
  const matches = [...content.matchAll(imageRegex)];

  const localImages = [];
  const currentDir = path.dirname(filePath);

  for (const match of matches) {
    const imagePath = match[2];

    // 检查是否为相对路径（本地图片）
    if (imagePath.startsWith('./') || imagePath.startsWith('../') || !imagePath.startsWith('http')) {
      const fullPath = path.resolve(currentDir, imagePath);
      localImages.push(fullPath);
    }
  }

  return localImages;
}