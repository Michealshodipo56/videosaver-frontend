// Oracle remains the primary origin. Render is used only after a bounded
// liveness check fails. This checks health, never sends media URLs or tokens.
export const ORACLE_TIMEOUT_MS = 7000;
export const RENDER_TIMEOUT_MS = 75000;
const CACHE_KEY = 'videosaver:backend-selection-v1';
const CACHE_MS = 10 * 60_000;
const VISITOR_HOSTS = new Set(['videosaver.vercel.app', 'videosaver-frontend.vercel.app']);
const BOT = /bot|crawler|spider|headless|facebookexternalhit|preview|lighthouse|slurp/i;

export function isGenuineVisitor(win, doc, browser) {
    return VISITOR_HOSTS.has(win.location.hostname) && win.top === win
        && !browser.webdriver && !BOT.test(browser.userAgent)
        && doc.visibilityState === 'visible' && !doc.prerendering;
}

export function createBackendRouter({ primary, fallback, fetchHealth = fetch, storage, now = Date.now, timeoutSignal = AbortSignal.timeout }) {
    let selection;
    async function healthy(origin, timeoutMs) {
        try {
            const response = await fetchHealth(origin + '/api/health', {
                method: 'GET', credentials: 'omit', cache: 'no-store',
                redirect: 'error', referrerPolicy: 'no-referrer',
                signal: timeoutSignal(timeoutMs)
            });
            if (!response.ok) return false;
            return (await response.json()).status === 'ok';
        } catch {
            return false;
        }
    }

    function select() {
        if (selection) return selection;
        selection = (async () => {
            // Keep local and same-origin development unchanged.
            if (!fallback || !primary || primary === fallback) return primary;
            try {
                const item = JSON.parse(storage?.getItem(CACHE_KEY) || 'null');
                if (item && [primary, fallback].includes(item.origin) &&
                    item.time <= now() && now() - item.time < CACHE_MS) return item.origin;
            } catch { /* storage is optional */ }

            let origin;
            if (await healthy(primary, ORACLE_TIMEOUT_MS)) origin = primary;
            else if (await healthy(fallback, RENDER_TIMEOUT_MS)) origin = fallback;
            else throw new Error('Video service is unavailable or still starting. Refresh the page and try again.');
            try {
                storage?.setItem(CACHE_KEY, JSON.stringify({ origin, time: now() }));
            } catch { /* storage is optional */ }
            return origin;
        })();
        return selection;
    }

    return { select };
}

export function warmWhenVisible(router, win, doc, browser) {
    if (!VISITOR_HOSTS.has(win.location.hostname) || win.top !== win ||
        browser.webdriver || BOT.test(browser.userAgent)) return;
    function start() {
        if (!isGenuineVisitor(win, doc, browser)) return;
        doc.removeEventListener('visibilitychange', start);
        doc.removeEventListener('prerenderingchange', start);
        void router.select().catch(() => {});
    }
    doc.addEventListener('visibilitychange', start);
    doc.addEventListener('prerenderingchange', start);
    start();
}
