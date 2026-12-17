/**
 * A short human label for a post, for notifications and message references.
 * Titles are optional, so fall back to the start of the text.
 */
export const postLabel = (post, max = 80) => {
    const title = post?.title?.trim();
    if (title) return title;
    const text = (post?.content ?? '').replace(/\s+/g, ' ').trim();
    if (!text) return 'a post';
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};
