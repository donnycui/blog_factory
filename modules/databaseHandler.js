// modules/databaseHandler.js
import { getSupabaseClient } from '../utils/supabaseClient.js';
import { POSTS_TABLE, IMAGES_TABLE } from '../config.js';
import { generateSlug } from '../utils/helpers.js';
import { sanitizeCategory } from '../utils/validators.js';

/**
 * 保存博客到数据库
 * @param {Object} postData - 博客数据
 * @param {Object} context - 上下文对象
 * @returns {Promise<Object>} 保存的记录
 */
export async function saveToDatabase(postData, context = {}) {
  if (!postData || typeof postData !== 'object') {
    throw new Error('必须提供有效的博客数据对象');
  }

  const supabase = getSupabaseClient();
  const tableName = context.postsTable || POSTS_TABLE;

  // 验证必需字段
  if (!postData.title || !postData.content) {
    throw new Error('标题 (title) 和内容 (content) 是必需的');
  }

  try {
    // 准备插入的数据
    const insertData = {
      title: postData.title,
      slug: postData.slug || generateSlug(postData.title),
      excerpt: postData.excerpt || '',
      content: postData.content,
      cover_url: postData.cover_url || null,
      images: postData.images || [],
      category: sanitizeCategory(postData.category),
      tags: postData.tags || [],
      meta_description: postData.meta_description || '',
      status: postData.status || 'published',
      published_at: postData.published_at || new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    // 检查是否已存在相同的 slug
    const { data: existingPost } = await supabase
      .from(tableName)
      .select('id')
      .eq('slug', insertData.slug)
      .single();

    let result;

    if (existingPost) {
      // 如果存在相同的 slug，更新现有记录
      const { data, error } = await supabase
        .from(tableName)
        .update(insertData)
        .eq('id', existingPost.id)
        .select()
        .single();

      if (error) {
        throw new Error(`更新博客失败: ${error.message}`);
      }

      result = data;
    } else {
      // 插入新记录
      const { data, error } = await supabase
        .from(tableName)
        .insert(insertData)
        .select()
        .single();

      if (error) {
        throw new Error(`插入博客失败: ${error.message}`);
      }

      result = data;
    }

    // 如果提供了额外的图片数据，也可以保存到图片表
    if (postData.images && Array.isArray(postData.images) && postData.images.length > 0) {
      await saveImagesToTable(postData.images, result.id, context);
    }

    return result;
  } catch (error) {
    console.error('数据库保存失败:', error);
    throw new Error(`数据库保存失败: ${error.message}`);
  }
}

/**
 * 保存图片到图片表
 * @param {Array} images - 图片数组
 * @param {number} postId - 关联的博客ID
 * @param {Object} context - 上下文对象
 */
async function saveImagesToTable(images, postId, context = {}) {
  const supabase = getSupabaseClient();
  const tableName = context.imagesTable || IMAGES_TABLE;

  try {
    const imageRecords = images.map((imgUrl, index) => ({
      post_id: postId,
      url: imgUrl,
      alt_text: `Blog image ${index + 1}`,
      is_cover: index === 0,
      created_at: new Date().toISOString()
    }));

    // 清除旧的图片记录（如果有）
    await supabase
      .from(tableName)
      .delete()
      .eq('post_id', postId);

    // 插入新的图片记录
    const { error } = await supabase
      .from(tableName)
      .insert(imageRecords);

    if (error) {
      console.warn(`保存图片记录时出错: ${error.message}`);
    }
  } catch (error) {
    console.warn('保存图片到数据库时出错:', error);
  }
}

/**
 * 从数据库获取博客
 * @param {string|number} identifier - 博客标识符（ID 或 slug）
 * @param {Object} context - 上下文对象
 * @returns {Promise<Object|null>} 博客数据或 null
 */
export async function getFromDatabase(identifier, context = {}) {
  const supabase = getSupabaseClient();
  const tableName = context.postsTable || POSTS_TABLE;

  try {
    let query;

    if (typeof identifier === 'number' || /^\d+$/.test(identifier)) {
      // 如果是数字，按 ID 查询
      query = supabase.from(tableName).select('*').eq('id', identifier).single();
    } else {
      // 否则按 slug 查询
      query = supabase.from(tableName).select('*').eq('slug', identifier).single();
    }

    const { data, error } = await query;

    if (error) {
      if (error.code === 'PGRST116') { // 记录不存在
        return null;
      }
      throw new Error(`获取博客失败: ${error.message}`);
    }

    return data;
  } catch (error) {
    console.error('数据库查询失败:', error);
    throw new Error(`数据库查询失败: ${error.message}`);
  }
}

/**
 * 删除博客
 * @param {string|number} identifier - 博客标识符（ID 或 slug）
 * @param {Object} context - 上下文对象
 * @returns {Promise<boolean>} 是否删除成功
 */
export async function deleteFromDatabase(identifier, context = {}) {
  const supabase = getSupabaseClient();
  const tableName = context.postsTable || POSTS_TABLE;

  try {
    let condition;

    if (typeof identifier === 'number' || /^\d+$/.test(identifier)) {
      condition = { id: parseInt(identifier) };
    } else {
      condition = { slug: identifier };
    }

    const { error } = await supabase
      .from(tableName)
      .delete()
      .match(condition);

    if (error) {
      throw new Error(`删除博客失败: ${error.message}`);
    }

    return true;
  } catch (error) {
    console.error('数据库删除失败:', error);
    throw new Error(`数据库删除失败: ${error.message}`);
  }
}

/**
 * 获取博客列表
 * @param {Object} filters - 过滤条件
 * @param {Object} context - 上下文对象
 * @returns {Promise<Array>} 博客列表
 */
export async function getList(filters = {}, context = {}) {
  const supabase = getSupabaseClient();
  const tableName = context.postsTable || POSTS_TABLE;

  try {
    let query = supabase.from(tableName).select('*');

    // 应用过滤条件
    if (filters.category) {
      query = query.eq('category', filters.category);
    }

    if (filters.status) {
      query = query.eq('status', filters.status);
    }

    if (filters.limit) {
      query = query.limit(parseInt(filters.limit));
    }

    if (filters.offset) {
      query = query.range(parseInt(filters.offset), parseInt(filters.offset) + parseInt(filters.limit || 10) - 1);
    }

    // 按发布时间降序排列
    query = query.order('published_at', { ascending: false });

    const { data, error } = await query;

    if (error) {
      throw new Error(`获取博客列表失败: ${error.message}`);
    }

    return data;
  } catch (error) {
    console.error('数据库查询失败:', error);
    throw new Error(`数据库查询失败: ${error.message}`);
  }
}