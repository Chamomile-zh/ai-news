import * as cheerio from 'cheerio';
import pLimit from 'p-limit';
import type { ArchiveItem, ArticleContent } from '../types.js';
import { fetchWithRetry } from '../utils/http.js';
import { normalizeUrl, joinUrl, getHost } from '../utils/url.js';
import { toISOString, parseISO } from '../utils/date.js';
import { maybeFixMojibake } from '../utils/text.js';

const MAX_PARAGRAPHS = 80;
const MAX_TOTAL_CHARS = 12000;
const CACHE_TTL_DAYS = 7;
const FAILED_RETRY_HOURS = 12;

const SKIP_EXTRACT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'm.youtube.com',
  'bilibili.com',
  'www.bilibili.com',
  'v.qq.com',
]);

const NOISE_SELECTORS = [
  'script',
  'style',
  'noscript',
  'iframe',
  'svg',
  'canvas',
  'nav',
  'footer',
  'aside',
  'form',
  'button',
  'input',
  'select',
  'textarea',
  '[role="navigation"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[aria-hidden="true"]',
  '.advertisement',
  '.ads',
  '.ad-container',
  '.sidebar',
  '.side-bar',
  '.comments',
  '#comments',
  '.comment-list',
  '.share-buttons',
  '.social-share',
  '.related-posts',
  '.recommended',
  '.newsletter',
  '.cookie-banner',
].join(', ');

const CONTENT_ROOT_SELECTORS = [
  '#js_content',
  '.rich_media_content',
  'article',
  '[role="main"]',
  'main',
  '.article-content',
  '.post-content',
  '.entry-content',
  '.markdown-body',
  '.article-body',
  '.post-body',
  '.content-body',
  '.news-content',
  '#article-content',
  '#content',
];

function cleanLine(text: string): string {
  return maybeFixMojibake(text).replace(/\s+/g, ' ').trim();
}

function countWords(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const latin = (text.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
  return cjk + latin;
}

function isLikelyBoilerplate(line: string): boolean {
  if (!line || line.length < 2) return true;
  const lower = line.toLowerCase();
  const junkExact = new Set([
    'share',
    'tweet',
    'copy link',
    'subscribe',
    'sign in',
    'log in',
    'menu',
    'home',
    'next',
    'previous',
    '分享',
    '收藏',
    '点赞',
    '在看',
    '转发',
    '评论',
    '举报',
    '返回顶部',
    '阅读原文',
  ]);
  if (junkExact.has(lower)) return true;
  if (/^(copyright|©|all rights reserved|版权所有|转载请注明)/i.test(line)) return true;
  return false;
}

function pickLeadImage($: cheerio.CheerioAPI, baseUrl: string): string | null {
  const candidates = [
    $('meta[property="og:image"]').attr('content'),
    $('meta[name="twitter:image"]').attr('content'),
    $('meta[property="twitter:image"]').attr('content'),
  ];
  for (const raw of candidates) {
    const val = (raw || '').trim();
    if (!val || val.startsWith('data:')) continue;
    const resolved = joinUrl(baseUrl, val);
    if (resolved.startsWith('http')) return resolved;
  }
  return null;
}

export function extractArticleFromHtml(
  html: string,
  url: string,
  fallbackExcerpt?: string | null
): Omit<ArticleContent, 'id' | 'fetched_at'> {
  const $ = cheerio.load(html);

  const rawTitle =
    $('meta[property="og:title"]').attr('content') ||
    $('meta[name="twitter:title"]').attr('content') ||
    $('article h1').first().text() ||
    $('h1').first().text() ||
    $('title').first().text() ||
    '';

  const rawExcerpt =
    $('meta[property="og:description"]').attr('content') ||
    $('meta[name="description"]').attr('content') ||
    $('meta[name="twitter:description"]').attr('content') ||
    fallbackExcerpt ||
    '';

  const rawByline =
    $('meta[name="author"]').attr('content') ||
    $('meta[property="article:author"]').attr('content') ||
    $('[rel="author"]').first().text() ||
    $('.author-name, .byline, #js_name').first().text() ||
    '';

  const leadImage = pickLeadImage($, url);

  // Strip non-content elements before text extraction
  $(NOISE_SELECTORS).remove();

  // Pick main container
  let $root: cheerio.Cheerio<any> | null = null;
  for (const sel of CONTENT_ROOT_SELECTORS) {
    const found = $(sel).first();
    if (found.length && cleanLine(found.text()).length >= 120) {
      $root = found;
      break;
    }
  }

  if (!$root) {
    let bestScore = 0;
    let bestEl: cheerio.Cheerio<any> | null = null;
    $('div, section').each((_, el) => {
      const $el = $(el);
      const pCount = $el.children('p').length;
      if (pCount < 2) return;
      const textLen = cleanLine($el.children('p').text()).length;
      const score = textLen + pCount * 40;
      if (score > bestScore) {
        bestScore = score;
        bestEl = $el;
      }
    });
    $root = bestEl || $('body');
  }

  const paragraphs: string[] = [];
  const seen = new Set<string>();
  let totalChars = 0;

  const pushParagraph = (line: string) => {
    if (!line || isLikelyBoilerplate(line)) return;
    if (seen.has(line)) return;
    if (paragraphs.length >= MAX_PARAGRAPHS || totalChars >= MAX_TOTAL_CHARS) return;
    seen.add(line);
    paragraphs.push(line);
    totalChars += line.length;
  };

  $root.find('h1, h2, h3, h4, p, blockquote, li, pre').each((_, el) => {
    if (paragraphs.length >= MAX_PARAGRAPHS || totalChars >= MAX_TOTAL_CHARS) return;
    const $el = $(el);
    // Avoid duplicating text already inside nested containers
    if ($el.parents('blockquote, pre').length > 0) return;

    const tag = (el.tagName || '').toLowerCase();
    const text = cleanLine($el.text());
    if (!text) return;

    if (tag === 'h1' || tag === 'h2') {
      if (text.length >= 2 && text.length <= 160) pushParagraph(`## ${text}`);
    } else if (tag === 'h3' || tag === 'h4') {
      if (text.length >= 2 && text.length <= 160) pushParagraph(`### ${text}`);
    } else if (tag === 'blockquote') {
      if (text.length >= 8) pushParagraph(`> ${text}`);
    } else if (tag === 'li') {
      if (text.length >= 10) pushParagraph(`• ${text}`);
    } else if (tag === 'pre') {
      if (text.length >= 4 && text.length <= 1500) pushParagraph(text);
    } else {
      if (text.length >= 12 || /[\u4e00-\u9fff]{6,}/.test(text)) {
        pushParagraph(text);
      }
    }
  });

  // Fallback for sites using <section>/<div> without <p> (e.g. some WeChat layouts)
  if (paragraphs.length < 2) {
    const rawBlocks = $root
      .text()
      .split(/\n{2,}|\r\n\r\n/)
      .map((s) => cleanLine(s))
      .filter((s) => s.length >= 20);
    for (const block of rawBlocks) {
      pushParagraph(block);
    }
  }

  const title = cleanLine(rawTitle) || null;
  const excerpt = cleanLine(rawExcerpt) || (paragraphs[0] ? paragraphs[0].replace(/^[#>\s•]+/, '').slice(0, 220) : null);
  const byline = cleanLine(rawByline).slice(0, 80) || null;

  const bodyText = paragraphs.join(' ');
  const wordCount = countWords(bodyText || excerpt || '');

  let status: 'ok' | 'partial' | 'failed' = 'failed';
  if ((totalChars >= 120 && paragraphs.length >= 2) || totalChars >= 220) {
    status = 'ok';
  } else if (excerpt && excerpt.length >= 25) {
    status = 'partial';
    if (paragraphs.length === 0) {
      paragraphs.push(excerpt);
    }
  }

  return {
    url,
    title,
    byline,
    excerpt,
    lead_image: leadImage,
    paragraphs,
    word_count: wordCount,
    status,
    error: status === 'failed' ? '未能从原文页面提取正文内容' : null,
  };
}

export async function fetchSingleArticle(
  item: ArchiveItem,
  now: Date
): Promise<ArticleContent> {
  const url = normalizeUrl(item.url);
  const host = getHost(url);
  const fallbackSummary = item.summary ? cleanLine(item.summary) : null;

  if (!url.startsWith('http') || SKIP_EXTRACT_HOSTS.has(host) || /\.pdf($|\?)/i.test(url)) {
    const paragraphs = fallbackSummary ? [fallbackSummary] : [];
    return {
      id: item.id,
      url: item.url,
      title: item.title_zh || item.title,
      byline: item.source || null,
      excerpt: fallbackSummary,
      lead_image: null,
      paragraphs,
      word_count: countWords(fallbackSummary || ''),
      fetched_at: toISOString(now)!,
      status: fallbackSummary ? 'partial' : 'failed',
      error: fallbackSummary ? null : '该来源为视频或特殊页面，建议点击原文查看',
    };
  }

  try {
    const res = await fetchWithRetry(url, {
      timeout: 12000,
      retries: 1,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      throw new Error(`Unsupported content-type: ${contentType.split(';')[0]}`);
    }

    const html = await res.text();
    const extracted = extractArticleFromHtml(html, item.url, fallbackSummary);

    return {
      id: item.id,
      ...extracted,
      fetched_at: toISOString(now)!,
    };
  } catch (e) {
    const errMsg = e instanceof Error ? e.message : String(e);
    if (fallbackSummary && fallbackSummary.length >= 20) {
      return {
        id: item.id,
        url: item.url,
        title: item.title_zh || item.title,
        byline: item.source || null,
        excerpt: fallbackSummary,
        lead_image: null,
        paragraphs: [fallbackSummary],
        word_count: countWords(fallbackSummary),
        fetched_at: toISOString(now)!,
        status: 'partial',
        error: errMsg,
      };
    }

    return {
      id: item.id,
      url: item.url,
      title: item.title_zh || item.title,
      byline: null,
      excerpt: null,
      lead_image: null,
      paragraphs: [],
      word_count: 0,
      fetched_at: toISOString(now)!,
      status: 'failed',
      error: errMsg,
    };
  }
}

export async function enrichArticleContents(
  items: ArchiveItem[],
  cache: Map<string, ArticleContent>,
  maxNewFetches: number,
  now: Date
): Promise<{
  articlesById: Record<string, ArticleContent>;
  cache: Map<string, ArticleContent>;
  stats: { cached: number; fetched: number; ok: number; partial: number; failed: number };
}> {
  const cutoff = new Date(now.getTime() - CACHE_TTL_DAYS * 24 * 60 * 60 * 1000);
  const failedRetryBefore = new Date(now.getTime() - FAILED_RETRY_HOURS * 60 * 60 * 1000);

  // Prune expired cache entries
  for (const [k, v] of cache) {
    const ts = parseISO(v.fetched_at);
    if (ts && ts < cutoff) {
      cache.delete(k);
    }
  }

  const articlesById: Record<string, ArticleContent> = {};
  const toFetch: ArchiveItem[] = [];
  let cachedCount = 0;

  for (const item of items) {
    const normUrl = normalizeUrl(item.url);
    const hit = cache.get(normUrl);
    if (hit) {
      const hitTs = parseISO(hit.fetched_at);
      const shouldRetryFailed = hit.status === 'failed' && (!hitTs || hitTs < failedRetryBefore);
      if (!shouldRetryFailed) {
        articlesById[item.id] = { ...hit, id: item.id };
        cachedCount++;
        continue;
      }
    }
    if (toFetch.length < maxNewFetches) {
      toFetch.push(item);
    } else if (item.summary && item.summary.trim().length >= 20) {
      const cleanSum = cleanLine(item.summary);
      articlesById[item.id] = {
        id: item.id,
        url: item.url,
        title: item.title_zh || item.title,
        byline: item.source || null,
        excerpt: cleanSum,
        lead_image: null,
        paragraphs: [cleanSum],
        word_count: countWords(cleanSum),
        fetched_at: toISOString(now)!,
        status: 'partial',
        error: null,
      };
    }
  }

  if (toFetch.length > 0) {
    const limit = pLimit(6);
    const results = await Promise.all(
      toFetch.map((item) => limit(() => fetchSingleArticle(item, now)))
    );

    for (let i = 0; i < toFetch.length; i++) {
      const item = toFetch[i];
      const article = results[i];
      const normUrl = normalizeUrl(item.url);
      cache.set(normUrl, article);
      if (article.status !== 'failed') {
        articlesById[item.id] = article;
      }
    }
  }

  let ok = 0;
  let partial = 0;
  let failed = 0;
  for (const art of Object.values(articlesById)) {
    if (art.status === 'ok') ok++;
    else if (art.status === 'partial') partial++;
    else failed++;
  }

  return {
    articlesById,
    cache,
    stats: {
      cached: cachedCount,
      fetched: toFetch.length,
      ok,
      partial,
      failed,
    },
  };
}

export function loadArticlesCache(data: Record<string, ArticleContent>): Map<string, ArticleContent> {
  const map = new Map<string, ArticleContent>();
  for (const [k, v] of Object.entries(data || {})) {
    if (k && v && typeof v === 'object') {
      map.set(k, v);
    }
  }
  return map;
}

export function articlesCacheToPojo(cache: Map<string, ArticleContent>): Record<string, ArticleContent> {
  const out: Record<string, ArticleContent> = {};
  for (const [k, v] of cache) {
    out[k] = v;
  }
  return out;
}
