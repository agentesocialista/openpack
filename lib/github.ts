import type { AppOption } from "@/lib/pack";

export type GitHubRepoRef = {
    owner: string;
    repo: string;
};

type GitHubRepoResponse = {
    name?: unknown;
    full_name?: unknown;
    html_url?: unknown;
    description?: unknown;
    owner?: {
        login?: unknown;
        avatar_url?: unknown;
    };
};

export type GitHubRepoErrorCode = "not-found" | "rate-limit" | "network";

export class GitHubRepoError extends Error {
    readonly code: GitHubRepoErrorCode;

    constructor(code: GitHubRepoErrorCode) {
        super(code);
        this.name = "GitHubRepoError";
        this.code = code;
    }
}

export const INVALID_GITHUB_REPO_MESSAGE =
    "Enter a GitHub repository like https://github.com/owner/repo or owner/repo.";

const OWNER_PATTERN =
    /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const AVATAR_SIZE = 160;

const GITHUB_HOSTS = new Set(["github.com", "www.github.com"]);

/**
 * Accepts a github.com URL, a bare `owner/repo` path, or an SSH clone URL.
 * Extra URL parts such as `/tree/main`, `.git`, queries and hashes are ignored.
 */
export function parseGitHubRepoInput(input: string): GitHubRepoRef | null {
    let value = input.trim();
    if (!value) return null;

    // git@github.com:owner/repo.git
    value = value.replace(/^git@github\.com:/i, "https://github.com/");

    if (!/^https?:\/\//i.test(value)) {
        // Allow `github.com/owner/repo` as well as `owner/repo`.
        if (/^(?:www\.)?github\.com\//i.test(value)) {
            value = `https://${value}`;
        } else {
            value = `https://github.com/${value.replace(/^\/+/, "")}`;
        }
    }

    let url: URL;
    try {
        url = new URL(value);
    } catch {
        return null;
    }

    if (!GITHUB_HOSTS.has(url.hostname.toLowerCase())) return null;

    const segments = url.pathname.split("/").filter(Boolean);
    if (segments.length < 2) return null;

    let owner: string;
    let repo: string;
    try {
        owner = decodeURIComponent(segments[0]);
        repo = decodeURIComponent(segments[1]).replace(/\.git$/i, "");
    } catch {
        return null;
    }

    if (!OWNER_PATTERN.test(owner)) return null;
    if (!REPO_PATTERN.test(repo) || repo === "." || repo === "..") return null;

    return { owner, repo };
}

export function getGitHubRepoOptionId(owner: string, repo: string) {
    return `github:${owner}/${repo}`.toLowerCase();
}

function blobToDataUrl(blob: Blob) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

function escapeXml(value: string) {
    return value.replace(
        /[<>&'"]/g,
        (character) =>
            ({
                "<": "&lt;",
                ">": "&gt;",
                "&": "&amp;",
                "'": "&apos;",
                '"': "&quot;",
            })[character]!,
    );
}

function fallbackAvatar(owner: string, repo: string) {
    const label = (owner[0] ?? "?").toUpperCase();
    const color = `#${((repo.length * 2654435761) >>> 0)
        .toString(16)
        .padStart(8, "0")
        .slice(2, 8)}`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" viewBox="0 0 ${AVATAR_SIZE} ${AVATAR_SIZE}"><rect width="${AVATAR_SIZE}" height="${AVATAR_SIZE}" rx="28" fill="${color}"/><text x="50%" y="52%" dominant-baseline="central" text-anchor="middle" font-family="monospace" font-size="84" font-weight="700" fill="#ffffff">${escapeXml(label)}</text></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function loadAvatarDataUrl(avatarUrl: string, signal: AbortSignal) {
    try {
        const url = new URL(avatarUrl);
        url.searchParams.set("s", String(AVATAR_SIZE));
        const response = await fetch(url, { signal });
        if (!response.ok) return null;
        const blob = await response.blob();
        if (!blob.type.startsWith("image/")) return null;
        return await blobToDataUrl(blob);
    } catch (error) {
        if (signal.aborted) throw error;
        return null;
    }
}

/**
 * Looks up a public GitHub repository and returns a picker option whose logo
 * is embedded as a data URL, so exported images never need a cross-origin
 * image fetch. Network and API failures become `GitHubRepoError`s.
 */
export async function fetchGitHubRepoOption(
    owner: string,
    repo: string,
    signal: AbortSignal,
): Promise<AppOption> {
    let response: Response;
    try {
        response = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`,
            {
                headers: { Accept: "application/vnd.github+json" },
                signal,
            },
        );
    } catch (error) {
        if (signal.aborted) throw error;
        throw new GitHubRepoError("network");
    }

    if (response.status === 404) {
        throw new GitHubRepoError("not-found");
    }

    if (response.status === 403 || response.status === 429) {
        const remaining = response.headers.get("x-ratelimit-remaining");
        if (response.status === 429 || remaining === "0") {
            throw new GitHubRepoError("rate-limit");
        }
    }

    if (!response.ok) {
        throw new GitHubRepoError("network");
    }

    let payload: GitHubRepoResponse;
    try {
        payload = (await response.json()) as GitHubRepoResponse;
    } catch (error) {
        if (signal.aborted) throw error;
        throw new GitHubRepoError("network");
    }

    const fullName =
        typeof payload.full_name === "string" ? payload.full_name : null;
    const name = typeof payload.name === "string" ? payload.name : null;
    const htmlUrl = typeof payload.html_url === "string" ? payload.html_url : null;
    const avatarUrl =
        typeof payload.owner?.avatar_url === "string"
            ? payload.owner.avatar_url
            : null;

    if (!fullName || !name || !htmlUrl) {
        throw new GitHubRepoError("network");
    }

    const [canonicalOwner, canonicalRepo] = fullName.split("/");
    const displayOwner = canonicalOwner || owner;
    const displayRepo = canonicalRepo || repo;

    const avatar = avatarUrl
        ? await loadAvatarDataUrl(avatarUrl, signal)
        : null;

    return {
        id: getGitHubRepoOptionId(displayOwner, displayRepo),
        name: fullName,
        logo: avatar ?? fallbackAvatar(displayOwner, displayRepo),
        url: htmlUrl,
    };
}

export function getGitHubRepoErrorMessage(error: unknown) {
    if (error instanceof GitHubRepoError) {
        if (error.code === "not-found") {
            return "That GitHub repository could not be found.";
        }
        if (error.code === "rate-limit") {
            return "GitHub API rate limit reached. Please try again later.";
        }
    }
    return "Could not reach GitHub. Check your connection and try again.";
}
