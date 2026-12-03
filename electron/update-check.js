const pkg = require('../package.json');

const REPO = 'Rizvan-1432/DevAgent';
const RELEASES_URL = `https://github.com/${REPO}/releases`;

function parseVersion(v) {
  return String(v || '')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
}

function isNewer(remote, local) {
  const a = parseVersion(remote);
  const b = parseVersion(local);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

function pickMacAsset(assets = [], arch = 'arm64') {
  const list = Array.isArray(assets) ? assets : [];
  const preferArm = arch === 'arm64';
  const score = (name) => {
    const n = String(name || '');
    if (!/\.(dmg|zip)$/i.test(n)) return -1;
    let s = 0;
    if (/universal/i.test(n)) s += 40;
    if (preferArm && /arm64|aarch64/i.test(n)) s += 30;
    else if (!preferArm && /(?:x64|x86_64|intel)(?!.*arm)/i.test(n)) s += 30;
    else if (!/arm64|aarch64|x64|x86_64/i.test(n)) s += 10;
    if (/-mac\.zip$/i.test(n)) s += 25;
    else if (/\.dmg$/i.test(n)) s += 15;
    else if (/\.zip$/i.test(n)) s += 10;
    return s;
  };
  const ranked = list
    .map((a) => ({ asset: a, s: score(a.name) }))
    .filter((x) => x.s >= 0)
    .sort((a, b) => b.s - a.s);
  const best = ranked[0]?.asset;
  if (!best) return null;
  return {
    name: best.name,
    url: best.browser_download_url,
    size: best.size,
    kind: /\.dmg$/i.test(best.name || '') ? 'dmg' : 'zip',
  };
}

/** @deprecated use pickMacAsset */
function pickDmgAsset(assets = []) {
  return pickMacAsset(assets, 'arm64');
}

async function fetchLatestRelease(githubToken = '') {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'DevAgent-UpdateCheck',
  };
  // Only send token if it looks real (avoid broken short values causing 401)
  const token = String(githubToken || '').trim();
  if (token.length >= 20) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    return await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function checkForUpdates({
  currentVersion = pkg.version,
  githubToken = '',
  skippedVersion = '',
  arch = 'arm64',
} = {}) {
  try {
    // Prefer public/unauthenticated access first for public repos.
    let res = await fetchLatestRelease('');
    if ((res.status === 401 || res.status === 403) && String(githubToken || '').trim().length >= 20) {
      res = await fetchLatestRelease(githubToken);
    }

    if (res.status === 404) {
      return {
        ok: true,
        updateAvailable: false,
        currentVersion,
        message: 'Релизов на GitHub пока нет. Когда выложите Release — обновления появятся здесь.',
        releasesUrl: RELEASES_URL,
      };
    }

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        updateAvailable: false,
        currentVersion,
        error:
          'Нет доступа к релизам GitHub. Репозиторий должен быть public, либо укажите рабочий GITHUB_TOKEN (длинный токен, не короткий текст).',
        releasesUrl: RELEASES_URL,
      };
    }

    if (!res.ok) {
      return {
        ok: false,
        updateAvailable: false,
        currentVersion,
        error: `GitHub ответил ${res.status}`,
        releasesUrl: RELEASES_URL,
      };
    }

    const data = await res.json();
    const latestVersion = String(data.tag_name || data.name || '').replace(/^v/i, '');
    if (!latestVersion) {
      return {
        ok: true,
        updateAvailable: false,
        currentVersion,
        message: 'Не удалось определить версию релиза',
        releasesUrl: RELEASES_URL,
      };
    }

    const updateAvailable = isNewer(latestVersion, currentVersion);
    const skipped = skippedVersion && skippedVersion === latestVersion;

    return {
      ok: true,
      updateAvailable: updateAvailable && !skipped,
      skipped,
      currentVersion,
      latestVersion,
      releaseName: data.name || latestVersion,
      releaseNotes: String(data.body || '').slice(0, 1200),
      releaseUrl: data.html_url || RELEASES_URL,
      releasesUrl: RELEASES_URL,
      macAsset: pickMacAsset(data.assets, arch),
      dmg: pickMacAsset(data.assets, arch),
      message: updateAvailable
        ? skipped
          ? `Версия ${latestVersion} пропущена`
          : `Доступна версия ${latestVersion}`
        : `У вас актуальная версия ${currentVersion}`,
    };
  } catch (err) {
    const msg = err?.name === 'AbortError' ? 'Таймаут проверки обновлений' : err.message || String(err);
    return {
      ok: false,
      updateAvailable: false,
      currentVersion,
      error: msg,
      releasesUrl: RELEASES_URL,
    };
  }
}

module.exports = {
  checkForUpdates,
  isNewer,
  pickMacAsset,
  RELEASES_URL,
  REPO,
};
