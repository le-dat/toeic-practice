export function escapeHtml(text) {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Revalidated on every load, so data always matches the version of the code reading it. */
export async function fetchJson(path) {
    const resp = await fetch(path, { cache: 'no-cache' });
    if (!resp.ok) throw new Error(`Không tải được ${path}`);
    return resp.json();
}
