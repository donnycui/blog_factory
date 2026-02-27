// 主流程 orchestrator
import { validateInput } from './utils/validators.js';
import { generateContent } from './modules/contentGenerator.js';
import { generateImages, uploadImages } from './modules/imageProcessor.js';
import { saveToDatabase, updatePostStatus, getPendingReviews } from './modules/databaseHandler.js';
import { syncFromGitHub } from './modules/syncHandler.js';
import { retryAsync } from './utils/helpers.js';

export default async function (input, context = {}) {
  try {
    // 根据输入类型决定处理流程
    if (input.action) {
      switch (input.action) {
        case 'sync_from_github':
          return await handleGitHubSync(input, context);
        case 'update_status':
          return await handleStatusUpdate(input, context);
        case 'get_pending_reviews':
          return await handleGetPendingReviews(input, context);
        default:
          return await handleStandardFlow(input, context);
      }
    } else {
      // 默认标准流程
      return await handleStandardFlow(input, context);
    }
  } catch (error) {
    console.error('技能执行失败:', error);
    return {
      status: "error",
      message: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    };
  }
}

// 标准博客创建流程
async function handleStandardFlow(input, context) {
  // 验证输入
  const validation = validateInput(input);
  if (!validation.isValid) {
    return {
      status: "error",
      message: "输入验证失败",
      errors: validation.errors
    };
  }

  const { topic, category = "ai", content: existingContent, images: existingImages } = input;

  // 生成内容
  const content = await retryAsync(
    () => generateContent(topic, category, { ...context, existingContent }),
    3, 2000
  );

  // 生成或处理图片
  let images;
  if (existingImages && Array.isArray(existingImages) && existingImages.length > 0) {
    // 如果提供了现有图片，直接使用
    images = existingImages;
  } else {
    // 否则生成新图片
    images = await retryAsync(
      () => generateImages(content.title, context),
      3, 2000
    );
  }

  // 上传图片到存储
  const uploaded = await retryAsync(
    () => uploadImages(images, context),
    3, 2000
  );

  // 保存到数据库
  const record = await retryAsync(() => saveToDatabase({
    ...content,
    cover_url: uploaded.cover,
    images: uploaded.images,
    category,
    source: 'standard_flow'
  }, context), 3, 2000);

  return {
    status: "success",
    post: record,
    message: "博客发布成功"
  };
}

// GitHub 同步流程
async function handleGitHubSync(input, context) {
  const { repoPath, markdownFiles } = input;

  if (!repoPath || !markdownFiles) {
    return {
      status: "error",
      message: "GitHub 同步需要提供 repoPath 和 markdownFiles"
    };
  }

  const syncResult = await syncFromGitHub({
    repoPath,
    markdownFiles
  }, context);

  return {
    status: "success",
    message: "GitHub 同步完成",
    results: syncResult
  };
}

// 更新博客状态（审核流程）
async function handleStatusUpdate(input, context) {
  const { postId, newStatus, reviewer } = input;

  if (!postId || !newStatus) {
    return {
      status: "error",
      message: "更新状态需要提供 postId 和 newStatus"
    };
  }

  try {
    const updatedPost = await updatePostStatus(postId, newStatus, reviewer, context);

    return {
      status: "success",
      message: `博客状态已更新为 ${newStatus}`,
      post: updatedPost
    };
  } catch (error) {
    return {
      status: "error",
      message: `更新博客状态失败: ${error.message}`
    };
  }
}

// 获取待审核的博客
async function handleGetPendingReviews(input, context) {
  try {
    const pendingPosts = await getPendingReviews(context);

    return {
      status: "success",
      message: "获取待审核博客列表成功",
      posts: pendingPosts,
      count: pendingPosts.length
    };
  } catch (error) {
    return {
      status: "error",
      message: `获取待审核博客失败: ${error.message}`
    };
  }
}