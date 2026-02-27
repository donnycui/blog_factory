// modules/contentGenerator.js
import OpenAI from 'openai';
import { OPENAI_API_KEY } from '../config.js';

const openai = OPENAI_API_KEY ? new OpenAI({ apiKey: OPENAI_API_KEY }) : null;

/**
 * 生成博客内容
 * @param {string} topic - 博客主题
 * @param {string} category - 博客分类
 * @param {Object} context - 上下文对象
 * @returns {Promise<Object>} 包含标题、摘要和内容的对象
 */
export async function generateContent(topic, category = 'ai', context = {}) {
  if (!topic || typeof topic !== 'string') {
    throw new Error('话题 (topic) 是必需的，且必须是字符串');
  }

  // 如果已有内容，则解析现有内容
  if (context.existingContent) {
    return parseExistingContent(context.existingContent, topic, category);
  }

  // 使用 AI 生成新内容
  if (openai) {
    return await generateWithAI(topic, category);
  } else {
    // 如果没有 API 密钥，返回基础结构
    return {
      title: topic,
      slug: generateSlug(topic),
      excerpt: `关于 ${topic} 的博客文章`,
      content: `# ${topic}\n\n这是关于 ${topic} 的博客文章。`,
      meta_description: `探讨 ${topic} 相关内容的文章`,
      tags: [category]
    };
  }
}

async function generateWithAI(topic, category) {
  try {
    const prompt = `
      请写一篇关于 "${topic}" 的专业博客文章。

      要求：
      1. 文章长度适中（800-1200字）
      2. 结构清晰，包含标题、摘要和正文
      3. 使用 Markdown 格式
      4. 包含合适的副标题和要点
      5. 分类为 "${category}"

      请按照以下 JSON 格式返回：
      {
        "title": "文章标题",
        "excerpt": "文章摘要（100字以内）",
        "content": "完整的 Markdown 格式内容",
        "meta_description": "SEO 描述",
        "tags": ["标签1", "标签2"]
      }
    `;

    const response = await openai.chat.completions.create({
      model: 'gpt-3.5-turbo',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.7,
      max_tokens: 2000
    });

    let content = response.choices[0].message.content.trim();

    // 尝试解析 JSON
    try {
      // 移除可能的代码块标记
      if (content.startsWith('```json')) {
        content = content.slice(7);
      }
      if (content.endsWith('```')) {
        content = content.slice(0, -3);
      }

      return JSON.parse(content);
    } catch (parseError) {
      // 如果无法解析 JSON，返回基本格式
      return {
        title: topic,
        slug: generateSlug(topic),
        excerpt: `关于 ${topic} 的博客文章`,
        content: content,
        meta_description: `探讨 ${topic} 相关内容的文章`,
        tags: [category]
      };
    }
  } catch (error) {
    console.error('AI 内容生成失败:', error);
    throw new Error(`AI 内容生成失败: ${error.message}`);
  }
}

function parseExistingContent(existingContent, topic, category) {
  // 解析现有的 Markdown 内容
  const lines = existingContent.split('\n');
  let title = topic;
  let excerpt = '';
  let content = existingContent;

  // 尝试从 Markdown 中提取标题
  const titleMatch = existingContent.match(/^#\s+(.+)$/m);
  if (titleMatch) {
    title = titleMatch[1];
  }

  // 提取摘要（前几行内容）
  const contentLines = lines.filter(line => !line.trim().startsWith('#'));
  excerpt = contentLines.slice(0, 3).join(' ').substring(0, 100) + '...';

  return {
    title,
    slug: generateSlug(title),
    excerpt,
    content: existingContent,
    meta_description: excerpt,
    tags: [category]
  };
}

function generateSlug(title) {
  return title
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}